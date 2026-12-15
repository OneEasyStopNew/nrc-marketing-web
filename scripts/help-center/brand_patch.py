"""Post-build step: put the NRC logo in a white bar above the blue header.
Usage: python3 brand_patch.py <built index.html> <logo.png>"""
import sys, base64, io
from PIL import Image
page, logo = sys.argv[1], sys.argv[2]
im = Image.open(logo).convert('RGBA'); h = 112; im = im.resize((round(im.width*h/im.height), h), Image.LANCZOS)
buf = io.BytesIO(); im.save(buf, 'PNG'); uri = 'data:image/png;base64,' + base64.b64encode(buf.getvalue()).decode()
s = open(page, encoding='utf-8').read()
old = '<header class="top"><div class="wrap">\n  <div class="brand"><a href="#home" id="brand"></a><nav id="links"></nav></div>'
new = ('<div class="bar"><div class="wrap"><div class="brand"><a class="logo" href="#home" aria-label="Help center home">'
       f'<img src="{uri}" alt="National Research Centers"></a><a href="#home" id="brand"></a><nav id="links"></nav></div></div></div>\n'
       '<header class="top"><div class="wrap">')
assert s.count(old) == 1, 'header markup changed; update brand_patch.py'
css = ('.bar{background:#fff;border-bottom:1px solid #e4e7ec;padding:10px 0}'
       '.bar .brand{margin:0;justify-content:flex-start;gap:14px}'
       '.bar .logo{display:block;line-height:0}.bar .logo img{height:44px;width:auto;display:block}'
       '.bar .brand a#brand{color:#14181f;font-size:17px;border-left:1px solid #e4e7ec;padding-left:14px}'
       '.bar .brand nav{margin-left:auto}.bar .brand nav a{color:var(--accent)!important;opacity:1;font-weight:600}'
       '.top{padding-top:30px}'
       '@media(max-width:560px){.bar .brand nav{display:none}.bar .logo img{height:36px}.bar .brand a#brand{font-size:15px}}')
assert s.count('</style>') >= 1
s = s.replace(old, new).replace('</style>', css + '</style>', 1)
open(page, 'w', encoding='utf-8').write(s)
print('patched', page, len(s))
