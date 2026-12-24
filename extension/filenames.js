(() => {
const CLIP_EXTENSIONS = new Map([['audio/wav','wav'],['video/webm','webm'],['video/mp4','mp4'],['video/quicktime','mov'],
    ['image/gif','gif'],['image/jpeg','jpg'],['image/png','png'],['image/webp','webp']]);
// Keep individual saves, folder exports and ZIP entries consistent.
const DEFAULT_PATTERN = '{title}';
function clipFilename(c, blob, template = DEFAULT_PATTERN, used = new Set(), seq = 1) {
  const mime = (blob?.type || c.mime || '').split(';')[0].toLowerCase();
  const ext = CLIP_EXTENSIONS.get(mime) || 'bin';
  const date = new Date(c.created || Date.now());
  const values = {title:c.name || 'Clip', site:c.site || 'Local', quality:c.h ? c.h+'p' : 'Original',
    date:Number.isFinite(+date) ? date.toISOString().slice(0,10) : '', ext,
    seq:String(Math.max(1, Math.floor(+seq) || 1)).padStart(3,'0'), format:ext.toUpperCase(), resolution:c.w && c.h ? c.w+'x'+c.h : 'Original'};
  const pattern = String(template || DEFAULT_PATTERN).slice(0,120).replace(/\.?\{ext\}$/i,'');
  let base = pattern.replace(/\{(title|site|quality|date|ext|seq|format|resolution)\}/g, (_,key) => values[key])
    .normalize('NFC').replace(/[\\/:*?"<>|\x00-\x1f\x7f\u202a-\u202e\u2066-\u2069]/g,' ')
    .replace(/\s+/g,' ').trim().replace(/\.(mp4|webm|gif|png|jpg|webp|wav|mov)$/i,'');
  base = [...base].slice(0,60).join('').replace(/[\u200d\ufe0f]+$/,'').replace(/^[. ]+|[. ]+$/g,'') || 'Clip';
  if (/^(con|prn|aux|nul|conin\$|conout\$|com[\d¹²³]|lpt[\d¹²³])(\.|$)/i.test(base)) base = '_'+base;
  let name = base+'.'+ext;
  for (let n=2; used.has(name.toLowerCase()); n++) name = base+' ('+n+').'+ext;
  used.add(name.toLowerCase());
  return name;
}
function saveBlob(blob, name) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 120000);
}
async function clipFiles(clips, pattern, signal, used = new Set(), read = c => ClipDB.getData(c.id)) {
  const files = [];
  for (const clip of clips) {
    signal?.throwIfAborted();
    const blob = await read(clip);
    if (!blob?.size) throw new Error('A clip has expired. Refresh your selection and try again.');
    files.push({name:clipFilename(clip,blob,pattern,used,files.length+1),blob});
  }
  return files;
}
Object.assign(globalThis,{clipFilename,DEFAULT_PATTERN,saveBlob,clipFiles});
})();
