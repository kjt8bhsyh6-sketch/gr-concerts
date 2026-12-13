# Renders og-card.png (1200x630) from brand colours and the site's own cityscape art. Run: python3 scripts/make-og-card.py
from PIL import Image, ImageDraw, ImageFont
W,H,S=1200,630,2
NAVY=(27,27,47); ORANGE=(228,87,46); CREAM=(247,245,240); WHITE=(255,255,255); MUTED=(203,206,220)
BOLD='/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf'
REG='/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf'
im=Image.new('RGB',(W*S,H*S),NAVY); d=ImageDraw.Draw(im)
def f(p,s): return ImageFont.truetype(p,s*S)
# orange accent bar
d.rectangle([0,0,W*S,14*S],fill=ORANGE)
# text block (left)
x=80*S
d.text((x,70*S),'GR',font=f(BOLD,200),fill=ORANGE)
d.text((x,290*S),'Happenings',font=f(BOLD,80),fill=WHITE)
d.text((x,420*S),'Live music, sports and seasonal',font=f(REG,32),fill=MUTED)
d.text((x,462*S),'events in Grand Rapids, MI',font=f(REG,32),fill=MUTED)
d.text((x,540*S),'grhappenings.com',font=f(BOLD,36),fill=ORANGE)
# guard: every text line must clear the art panel by 40px
for t,fn in (('Happenings',f(BOLD,80)),('Live music, sports and seasonal',f(REG,32)),('events in Grand Rapids, MI',f(REG,32))):
    assert x+d.textlength(t,font=fn)+40*S<=700*S, t
# art panel (right)
px0,py0,px1,py1=700*S,130*S,1130*S,500*S
d.rounded_rectangle([px0,py0,px1,py1],radius=28*S,fill=CREAM)
art=Image.open('assets/brand/cityscape.png').convert('RGBA')
aw=int(380*S); ah=int(art.height*aw/art.width)
art=art.resize((aw,ah),Image.LANCZOS)
im.paste(art,(px0+((px1-px0)-aw)//2,py0+((py1-py0)-ah)//2),art)
im=im.resize((W,H),Image.LANCZOS)
im.save('og-card.png',optimize=True)
print(im.size)
