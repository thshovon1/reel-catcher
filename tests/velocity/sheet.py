"""Join screenshots into one picture for a quick look. usage: sheet.py out.png cols a.png b.png …"""
import sys
from PIL import Image
ims=[Image.open(f).convert('RGB') for f in sys.argv[3:]]; n=int(sys.argv[2]); rows=[ims[i:i+n] for i in range(0,len(ims),n)]
im=Image.new('RGB',(max(sum(i.width+8 for i in r) for r in rows),sum(max(i.height for i in r)+8 for r in rows)),'#777'); y=0
for r in rows:
    x=0
    for i in r: im.paste(i,(x,y)); x+=i.width+8
    y+=max(i.height for i in r)+8
im.save(sys.argv[1])
