// Reel Catcher: which conversation a message box belongs to, and whether a form's file field is meant for attachments.
// Reads names, labels and headings of the page at the moment of a paste. Nothing is stored or sent.
globalThis.RCPlace = (() => {
  'use strict';
  const up = n => n.parentElement || (n.getRootNode && n.getRootNode().host) || null;
  const near = (n, sel) => { for (; n; n = up(n)) if (n.matches?.(sel)) return n; return null; };
  const holds = (n, t) => { for (; t; t = up(t)) if (t === n) return true; return false; };
  // everything below a node, also inside web components
  function* below(root, max = 20000) {
    const list = [root]; let n = 0;
    while (list.length) { const r = list.shift(); for (const el of r.querySelectorAll ? r.querySelectorAll('*') : []) { if (++n > max) return; yield el; if (el.shadowRoot) list.push(el.shadowRoot); } }
  }

  // ---- names without what changes by itself: counters, "typing…", "last seen" ----
  const w = s => new RegExp('(?<![\\p{L}\\p{N}])(?:' + s + ')(?![\\p{L}\\p{N}])', 'giu');
  const COUNT = /[([{]\s*\d[\d.,]*\+?\s*[)\]}]/g;
  const NEW = '(?:unread|new|missed|ungelesen\\p{L}*|neue\\p{L}*|non lue?s?|nouveaux?|nouvelles?|sin leer|nuev[oa]s?|n[ãa]o lid[oa]s?|nov[oa]s|непрочитанн\\p{L}*|новы\\p{L}*|অপঠিত|নতুন)';
  const THINGS = '(?:messages?|notifications?|chats?|nachrichten?|mitteilung(?:en)?|mensajes?|mensagens?|messaggi|сообщени\\p{L}*|বার্তা|মেসেজ)';
  const UNREAD = [w('\\d[\\d.,]*\\+?\\s+(?:' + NEW + '\\s+)?' + THINGS + '(?:\\s+(?:unread|non lus?|sin leer|n[ãa]o lidas?))?'), new RegExp('(?:^|[,·•|–—-])\\s*\\d[\\d.,]*\\+?\\s+' + NEW + '(?![\\p{L}\\p{N}])', 'giu')];
  const DOING = '(?:typing|writing|recording(?: (?:a voice message|audio))?|schreibt|tippt|écrit|escribiendo|digitando|sta scrivendo|печатает|লিখছেন?|টাইপ করছেন?)';
  const TYPES = new RegExp('\\s+(?:(?:is|are|est en train d.écrire)\\s+)?' + DOING + '\\s*(?:…|\\.{2,})?$', 'iu'), TYPING = new RegExp(DOING + '\\s*(?:…|\\.{2,})$', 'iu');
  const STATE = new RegExp('^(?:(?:is|are|currently)\\s+)?(?:' + DOING + '|online|offline|away|busy|idle|do not disturb|connecting|active(?: now)?|(?:active|last seen|seen|zuletzt|vu|en ligne|en línea|em linha|visto|últ\\p{L}*|был\\p{L}*|в сети|অনলাইন|সক্রিয়).{0,40}|\\d+\\s*(?:s|sec|m|min|h|hr|d|w)\\p{L}*\\.?(?: ago)?|\\d[\\d.,]*\\s+(?:members?|participants?|people|online|subscribers?|mitglieder|membres|miembros|membros|участник\\p{L}*|সদস্য))\\W*$', 'iu');
  function calm(text) {
    let s = String(text || '').normalize('NFC').replace(/\s+/g, ' ').replace(COUNT, ' '); for (const r of UNREAD) s = s.replace(r, ' ');
    const parts = s.split(/\s*[·•|]\s*|\s+[–—-]\s+|,\s+/).map(p => p.trim()).filter(p => /[\p{L}\p{N}]/u.test(p) && !STATE.test(p)), first = parts.shift();
    return first ? [first.replace(TYPES, ''), ...parts.filter(p => !TYPING.test(p))].join(' · ').replace(/\s+/g, ' ').trim().slice(0, 200) : '';
  }
  // the pieces of an element, kept apart: "Ann" and "online" must not read "Annonline"; a number in a badge is a counter
  function textOf(el) {
    let out = '', last = null; const walk = n => {
      for (const c of n.childNodes || []) {
        if (c.nodeType === 3) { const t = c.nodeValue; if (t.trim()) { out += (last && last !== c.parentNode ? ' · ' : '') + t; last = c.parentNode; } }
        else if (c.nodeType === 1 && !/^(?:SCRIPT|STYLE|SVG)$/i.test(c.tagName) && !(/^\s*\d+\+?\s*$/.test(c.textContent) && /badge|count|unread|notif/i.test((c.getAttribute('class') || '') + (c.getAttribute('aria-label') || '')))) walk(c);
        if (out.length > 300) return;
      }
    };
    walk(el); return out;
  }

  // ---- the conversation: the box's own name and the title above it ----
  const LISTS = '[role="log"],[role="feed"],[role="list"],[role="listitem"],[role="row"],[role="grid"],[role="article"],article,li,ul,ol,table', AREA = '[role="dialog"],dialog,[role="main"],main', HEAD = /^H[1-6]$/;
  const scrolls = n => n.scrollHeight > n.clientHeight + 4 && n.clientHeight > 0 && /auto|scroll/.test(getComputedStyle(n).overflowY);
  const listed = (el, area, target) => { for (let n = el; n && n !== area; n = up(n)) if ((n.matches(LISTS) || scrolls(n)) && !holds(n, target)) return true; return false; };
  // the same place in two like-built blocks: names above messages, not a title
  const twins = (a, b) => { while (a && b && a !== b) { if (a.tagName !== b.tagName) return false; a = up(a); b = up(b); } return !!a && a === b; };
  function pieces(area, target) {
    const heads = [], texts = [];
    for (const el of below(area)) {
      if (holds(target, el)) continue;
      const head = HEAD.test(el.tagName) || el.getAttribute('role') === 'heading';
      if (head ? heads.length < 60 : texts.length < 30 && [...el.childNodes].some(c => c.nodeType === 3 && c.nodeValue.trim())) {
        if (!head && (el.closest('h1,h2,h3,h4,h5,h6,[role="heading"],button,[role="button"],label,select,script,style,noscript,textarea,time') || !(target.compareDocumentPosition(el) & 2 || target.getRootNode() !== el.getRootNode()))) continue;
        if (!el.getClientRects().length || listed(el, area, target)) continue;
        const text = calm(textOf(el)); if (text) (head ? heads : texts).push({ el, text });
      }
    }
    for (const list of [heads, texts]) for (const a of list) a.many = list.some(b => b !== a && twins(a.el, b.el));
    return { heads, texts };
  }
  function conversation(target) {
    if (!target?.getAttribute || !target.getRootNode) return { moved: () => false };
    const label = () => JSON.stringify(['aria-label', 'aria-placeholder', 'data-placeholder', 'placeholder'].map(a => calm(target.getAttribute(a)))), was = label();
    const seen = [], box = near(target, AREA), take = (area, all) => { const p = pieces(area, target), one = p.heads.some(h => !h.many); seen.push(...p.heads.map(x => ({ ...x, area }))); if (!one && all) seen.push(...p.texts.slice(0, 2).map(x => ({ ...x, area }))); return one || (all && p.texts.length > 0); };
    if (box) take(box, true); else for (let n = up(target), i = 0; n && i < 40; n = up(n), i++) if (take(n, true)) break;
    // a part of the title is gone: the page may only have drawn it again
    const lost = x => { const now = x.el.isConnected ? calm(textOf(x.el)) : null; if (now === x.text || now === '') return 0; if (now !== null) return 2; const p = pieces(x.area, target); return p.heads.concat(p.texts).some(y => y.text === x.text) ? 0 : x.many ? 1 : 2; };
    return { moved() { if (label() !== was) return true; const gone = seen.map(lost); return gone.includes(2) || (gone.length > 0 && gone.every(g => g === 1)); } };
  }

  // ---- a file field: for attachments ('yes'), for something else or unclear ('ask') ----
  const CERTAIN = [w('avatars?|(?:profile|cover) ?(?:pic(?:ture)?|photo|image|img|foto|banner)s?|portraits?|head ?shots?|thumb(?:nail)?s?|logos?|banners?|cover ?(?:letter|page)|passports?|licen[cs]es?|r[ée]sum[ée]s?|cv|curriculum(?: vitae)?|signatures?|id ?cards?|certificates?|transcripts?|invoices?|receipts?|(?:photo|picture|image)s? of (?:you|yourself)|your (?:photo|picture|portrait)|' +
      '(?:profil|titel)(?:bild|foto)(?:er|s)?|lebensl[aä]uf\\p{L}*|ausweis\\p{L}*|bewerbung\\p{L}*|unterschrift|photo de (?:profil|couverture)|pi[èe]ce d.identit[ée]|lettre de motivation|foto de (?:perfil|portada|capa|usuario)|imagen de perfil|imagem de perfil|curr[íi]cul(?:o|um)s?|foto (?:del )?profilo|immagine (?:del )?profilo|profielfoto|profil(?: |e)?(?:foto|resm|bild)\\p{L}*|zdjęcie profilowe|' +
      'фото(?:графия)? (?:профиля|обложки)|аватар\\p{L}*|резюме|паспорт\\p{L}*|প্রোফাইল (?:ছবি|ফটো|পিকচার)|জীবনবৃত্তান্ত|পাসপোর্ট|प्रोफ़ाइल (?:फ़ोटो|चित्र)|صورة (?:الملف الشخصي|شخصية)|السيرة الذاتية'), /头像|頭像|简历|履歴書|プロフィール(?:写真|画像)|프로필 ?사진|이력서/u];
  const FORMS = w('(?:edit|update|your|my|create|complete)?\\s*(?:profile|account|registration)|(?:job )?application|apply|sign ?up|register|settings|preferences|profil(?: bearbeiten)?|konto|modifier le profil|mon profil|mi perfil|editar perfil|meu perfil|профиль|প্রোফাইল');
  const SEND = 'attach\\p{L}*|anhang|anhäng\\p{L}*|anlagen?|joindre|jointes?|adjunt\\p{L}*|anex\\p{L}*|allega\\p{L}*|bijlagen?|прикреп\\p{L}*|влож\\p{L}*|সংযু\\p{L}*|chat|messages?|msg|comments?|repl(?:y|ies)|dm|post';
  const STRONG = [w(SEND), /添付|附件|첨부/u], WEAK = w('media|files?|photos?|videos?|images?|gifs?|pictures?|pics?|upload\\p{L}*|browse|choose|select|fotos?|dateien?|bilder?|fichiers?|archivos?|arquivos?|файл\\p{L}*|фото|видео|ছবি|ভিডিও|ফাইল');
  const TALK = [w('messages?|msg|chat\\p{L}*|repl(?:y|ies)|comments?|post|tweet|write|say|type|caption|what.s|nachricht\\p{L}*|antwort\\p{L}*|kommentar\\p{L}*|schreib\\p{L}*|répon\\p{L}*|commentaires?|commenter|écri\\p{L}*|mensaj\\p{L}*|escrib\\p{L}*|respond\\p{L}*|coment\\p{L}*|mensag\\p{L}*|escrev\\p{L}*|messaggi\\p{L}*|scrivi|rispondi|berichte?|reageer|сообщени\\p{L}*|напи\\p{L}*|ответ\\p{L}*|коммент\\p{L}*|বার্তা|মেসেজ|লিখুন|মন্তব্য|संदेश|टिप्पणी|رسالة|تعليق|اكتب'), /消息|讯息|訊息|评论|評論|メッセージ|コメント|返信|메시지|댓글/u];
  const some = (list, s) => [].concat(list).some(r => { r.lastIndex = 0; return r.test(s); });
  // an id such as "c", ":r3:" or "editor-2" does not say what a box is for
  const NOTHING = /^(?:editors?|editable|inputs?|text(?:box|area)?|box|fields?|contents?|rich|root|main|form|control|div|new|the|mui|ember|react|draft|quill|ql|js)$/i;
  const meant = s => plain(s).split(/[^\p{L}]+/u).filter(p => p.length > 2 && !NOTHING.test(p)).join(' ');
  const plain = s => String(s || '').replace(/(\p{Ll})(\p{Lu})/gu, '$1 $2').replace(/[_\-.[\]/]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 300);
  const byId = (el, attr) => (el.getAttribute?.(attr) || '').split(/\s+/).filter(Boolean).map(id => el.getRootNode?.().getElementById?.(id)?.textContent || '').join(' ');
  function field(input, scope, target) {
    const get = (el, a) => el?.getAttribute?.(a) || '';
    let before = ''; if (!input.labels?.length) for (let n = input.previousSibling; n && !before; n = n.previousSibling) { if (n.nodeType === 1 && (n === target || n.contains?.(target) || /^(?:INPUT|TEXTAREA|SELECT|BUTTON)$/.test(n.tagName))) break; before = (n.nodeType === 3 || /^(?:SPAN|B|STRONG|P|SMALL|EM|I|DIV)$/.test(n.tagName || '') ? n.textContent || '' : '').trim(); }
    const set = input.closest?.('fieldset'), legend = set && scope.contains?.(set) ? set.querySelector?.('legend')?.textContent || '' : '';
    const shown = plain([get(input, 'title'), get(input, 'aria-label'), byId(input, 'aria-labelledby'), byId(input, 'aria-describedby'), ...[...(input.labels || [])].map(l => l.textContent), legend, before.length <= 80 ? before : ''].join(' ')), own = plain([input.name, input.id].join(' ') + ' ' + shown);
    const box = plain(['aria-label', 'aria-placeholder', 'data-placeholder', 'placeholder', 'title'].map(a => get(target, a)).concat(byId(target, 'aria-labelledby'), [...(target.labels || [])].map(l => l.textContent), meant(get(target, 'name') + ' ' + get(target, 'id'))).join(' '));
    const name = shown.slice(0, 60) || plain(input.name).slice(0, 60);
    const heads = scope.querySelectorAll ? [...scope.querySelectorAll('h1,h2,h3,h4,h5,h6,[role="heading"]')].slice(0, 6).map(h => h.textContent) : [], about = plain([get(scope, 'aria-label'), byId(scope, 'aria-labelledby'), get(scope, 'name'), get(scope, 'id'), ...heads].join(' '));
    const talk = some(TALK, box) || (!box && !!target.isContentEditable), strong = some(STRONG, own);
    const answer = some(CERTAIN, own) || get(target, 'type') === 'search' || get(target, 'role') === 'searchbox' ? 'ask'
      : some(FORMS, about) && !strong ? 'ask'
      : strong ? 'yes'
      : talk && (!shown || some(WEAK, shown)) ? 'yes' : 'ask';
    return { answer, name };
  }
  return Object.freeze({ conversation, field, calm });
})();
