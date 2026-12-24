"""Saving a video repacks it. Are its pictures, sound and times still those of the source? usage: capture_bytes.py [app] [how often]"""
import sys, base64, hashlib, subprocess; from harness import *
J="""async ([u, job]) => { const r = await chrome.runtime.sendMessage({type:'grab', job, urls:[u], meta:{name:job, kind:'video', key:'qa:'+job}}); if (!r.ok) return ''; let c; for (let i=0;i<100&&!c;i++) { c=(await ClipDB.allMeta()).find(c=>c.name===job); if(!c) await new Promise(k=>setTimeout(k,100)); } const u8=new Uint8Array(await (await ClipDB.getData(c.id)).arrayBuffer()); let s=''; for (let i=0;i<u8.length;i+=32768) s+=String.fromCharCode(...u8.subarray(i,i+32768)); return btoa(s) }"""
def streams(b):
    o=[]
    for m in ('v','a'): o.append(subprocess.run(['ffmpeg','-v','error','-i','pipe:0','-map','0:'+m,'-c','copy','-f','framehash','-'],input=b,capture_output=True).stdout)
    def rows(x): return [tuple(p.strip() for p in l.split(',')[1:]) for l in x.decode().splitlines() if not l.startswith('#')]
    return [rows(x) for x in o]
src=media('video.mp4').read_bytes(); seen={}
with serve() as url, browser((sys.argv[1] if len(sys.argv) > 1 else 'extension')) as x:
    p=x.page('popup.html')
    for i in range(int(sys.argv[2] if len(sys.argv) > 2 else 6)):
        b=base64.b64decode(p.evaluate(J,[url+'/video.mp4?%d'%i,'j%d'%i])); seen.setdefault(hashlib.sha256(b).hexdigest()[:8],[b,0])[1]+=1

def secs(b): return [[round(float(l.split(',')[0]),3) for l in subprocess.run(['ffprobe','-v','error','-select_streams',m,'-show_entries','packet=pts_time','-of','csv=p=0','pipe:0'],input=b,capture_output=True,text=False).stdout.decode().splitlines() if l] for m in ('v','a')]
A=secs(src); B=secs(list(seen.values())[0][0]); print('largest time difference, ms', [round(max(abs(p-q) for p,q in zip(sorted(a),sorted(b)))*1000,1) for a,b in zip(A,B)], 'first', [a[0] for a in A], [b[0] for b in B])
S0=streams(src); print((sys.argv[1] if len(sys.argv) > 1 else 'extension'), 'source',len(src),[len(k) for k in S0])
good = True
for h, (b, n) in seen.items():
    same = [[r[-1] for r in a] == [r[-1] for r in c] for a, c in zip(streams(b), S0)]; late = [round(max(abs(p - q) for p, q in zip(sorted(a), sorted(c))) * 1000, 1) for a, c in zip(A, secs(b))]; good &= all(same) and max(late) <= 1
    print('PASS' if all(same) and max(late) <= 1 else 'FAIL', h, 'saved', n, 'times,', len(b), 'bytes: every picture and sound packet as in the source', same, '· largest time difference in ms', late)
sys.exit(not good)
