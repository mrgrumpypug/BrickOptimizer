"""Generate the original harbor models, example inventories and synthetic quotes.

Run with Python 3.11+ from the repository root. No network or third-party assets.
The space unit is one stud in XY and one plate in Z. The rendering recipe uses
the same list as the .ldr writer. Its underside detail is intentionally omitted.
"""
from collections import Counter, defaultdict
from pathlib import Path
import csv
import json

OUT = Path("examples")
CACHE = Path("output/models")
OUT.mkdir(exist_ok=True)
CACHE.mkdir(exist_ok=True, parents=True)
# (short side, long side) in studs
BRICKS = {(1,1):3005,(1,2):3004,(1,3):3622,(1,4):3010,(1,6):3009,(1,8):3008,
          (2,2):3003,(2,3):3002,(2,4):3001,(2,6):2456,(2,8):3007}
PLATES = {(1,1):3024,(1,2):3023,(1,3):3623,(1,4):3710,(1,6):3666,(1,8):3460,
          (2,2):3022,(2,3):3021,(2,4):3020,(2,6):3795,(2,8):3034,(4,4):3031,
          (4,6):3032,(4,8):3035,(6,6):3958,(6,8):3036,(8,8):41539}
BLACK, BLUE, GREEN, RED, YELLOW, WHITE, TAN = 0,1,2,4,14,15,19
GLASS, AMBER, SEA, GRAY, ROCK, EARTH = 33,46,3,71,72,70
ORANGE, PINE, SAND, LIME, AZURE = 25,288,28,27,321
MODELS = {}

class Model:
    def __init__(self,slug,title):
        self.slug,self.title = slug,title
        self.pieces,self.occupied,self.links = [],{},defaultdict(set)
        MODELS[slug] = self

    def add(self,x,y,z,w,d,c,h=3,*,hidden=False):
        code = (BRICKS if h==3 else PLATES)[tuple(sorted((w,d)))]
        n=len(self.pieces)
        for i in range(x,x+w):
            for j in range(y,y+d):
                lower=self.occupied.get((i,j,z-1))
                if lower is not None:
                    self.links[lower].add(n)
                    self.links[n].add(lower)
                for k in range(z,z+h):
                    p=(i,j,k)
                    assert p not in self.occupied, (self.slug,"overlap",p,self.pieces[self.occupied[p]])
                    self.occupied[p]=n
        assert z==0 or self.links[n], (self.slug,"unsupported",x,y,z,w,d,c)
        self.pieces.append(dict(part=str(code),color=str(c),x=x,y=y,z=z,w=w,d=d,h=h,hidden=hidden))

    def plate(self,x,y,z,w,d,c):
        self.add(x,y,z,w,d,c,1)

    def verify(self):
        seen,stack=set(),[0]
        while stack:
            n=stack.pop()
            if n not in seen:
                stack.extend(self.links[n]-seen)
                seen.add(n)
        assert len(seen)==len(self.pieces), (self.slug,"disconnected", [v for i,v in enumerate(self.pieces) if i not in seen][:5])
        for p in self.pieces:
            if not p['hidden']:
                continue
            # All six cardinal rays from every interior cell must meet an opaque part.
            for k in range(p['z'],p['z']+p['h']):
                for a,b,c in ((1,0,0),(-1,0,0),(0,1,0),(0,-1,0),(0,0,-1),(0,0,1)):
                    x,y,z=p['x'],p['y'],k
                    while True:
                        x,y,z=x+a,y+b,z+c
                        q=self.pieces[self.occupied[x,y,z]]
                        if not q['hidden'] and int(q['color']) not in {GLASS,AMBER}:
                            break

    def save(self):
        self.verify()
        lines=["0 "+self.title, "0 Name: "+self.slug+".ldr", "0 Author: BrickOptimizer", "0 // Original inventory fixture"]
        previous=0
        for p in sorted(self.pieces,key=lambda p:p["z"]):
            if p["z"]!=previous:
                lines.append("0 STEP")
                previous=p["z"]
            # The long axis of the rectangular primitive is X. Up is -Y.
            rotation="1 0 0 0 1 0 0 0 1" if p["w"]>=p["d"] else "0 0 1 0 1 0 -1 0 0"
            lines.append("1 %s %d %d %d %s %s.dat" % (p["color"],20*p["x"]+10*p["w"],
              -8*(p["z"]+p["h"]),-20*p["y"]-10*p["d"],rotation,p["part"]))
        (OUT/(self.slug+".ldr")).write_text("\n".join(lines)+"\n", encoding="utf-8", newline="\n")
        (CACHE/(self.slug+".json")).write_text(json.dumps(self.pieces))
        print(self.slug,len(self.pieces),"pieces",len(self.bill()),"variants")

    def bill(self):
        return Counter((p["part"],p["color"]) for p in self.pieces)

def fir(m,x,y,z,big=True):
    m.add(x,y,z,1,1,EARTH)
    for i in range(2 if big else 1):
        m.plate(x-1,y,z+3+i*3,3,1,PINE)
        m.plate(x,y-1,z+4+i*3,1,3,GREEN)
        m.plate(x-1,y,z+5+i*3,3,1,PINE)
    m.add(x,y,z+(9 if big else 6),1,1,GREEN if big else PINE)

def cabin(m,x,y,z):
    b,p=m.add,m.plate
    for level in range(2):
        k=z+level*3
        b(x,y,k,1,1,TAN)
        b(x+1,y,k,1,1,EARTH)
        b(x+2,y,k,1,1,TAN)
        b(x+3,y,k,2,1,GLASS if level else WHITE)
        b(x+5,y,k,1,1,TAN)
        for pos in (x,x+5):
            b(pos,y+1,k,1,1,TAN)
            b(pos,y+2,k,1,1,GLASS if level else TAN)
            b(pos,y+3,k,1,1,TAN)
        b(x,y+4,k,6,1,TAN)
    z+=6
    for i in range(3):
        p(x-1+i*2,y-1,z,2,6,ROCK)
    p(x+5,y-1,z,2,6,ROCK)
    for i in range(2):
        p(x-1,y+i*4-1,z+1,8,1,RED)
    p(x-1,y,z+1,4,2,RED)
    p(x+3,y,z+1,4,2,RED)
    p(x-1,y+2,z+1,8,1,RED)
    p(x-1,y+4,z+1,8,1,RED)
    for step in (0,1):
        q=y+step
        p(x-1,q,z+2+step,8,2 if not step else 1,RED)
        p(x-1,y+3,z+2+step,8,2 if not step else 1,RED)
        p(x-1,y+2,z+2+step,8,1,RED)
    p(x-1,y+2,z+4,8,1,RED)
    b(x+4,y+2,z+5,1,1,ROCK)
    p(x+4,y+2,z+8,1,1,BLACK)

def tower(m,x,y,z,levels,beacon):
    p,b=m.plate,m.add
    p(x-1,y-1,z,6,6,ROCK)
    p(x-1,y-1,z+1,6,6,WHITE)
    z+=2
    for i in range(levels):
        k=z+i*3
        col=RED if i%4 in (2,3) else WHITE
        if not i or i%4==1:
            b(x,y,k,1,1,col)
            b(x+1,y,k,2,1,EARTH if i<2 else BLACK)
            b(x+3,y,k,1,1,col)
        else:
            b(x,y,k,4,1,col)
        b(x,y+1,k,1,2,col)
        b(x+3,y+1,k,1,2,BLACK if i in (4,8) else col)
        b(x,y+3,k,4,1,col)
        if i==3 and beacon:
            for dx in (1,2):
                for dy in (1,2):
                    b(x+dx,y+dy,k,1,1,GLASS,hidden=True)
        else:
            b(x+1,y+1,k,2,2,GRAY)
    z+=3*levels
    p(x,y,z,4,4,BLACK)
    p(x-1,y-1,z+1,6,6,WHITE)
    p(x-1,y-1,z+2,6,6,BLACK)
    for dx in (-1,4):
        for dy in (-1,4):
            p(x+dx,y+dy,z+3,1,1,WHITE)
    if beacon:
        for i in (0,3):
            for j in (0,3):
                b(x+i,y+j,z+3,1,1,BLACK)
        b(x+1,y,z+3,2,1,AMBER)
        b(x+1,y+3,z+3,2,1,AMBER)
        b(x,y+1,z+3,1,2,AMBER)
        b(x+3,y+1,z+3,1,2,AMBER)
        b(x+1,y+1,z+3,2,2,YELLOW)
        p(x-1,y-1,z+6,6,6,BLACK)
        p(x,y,z+7,4,4,RED)
        p(x+1,y+1,z+8,2,2,RED)
        p(x+1,y+1,z+9,2,2,BLACK)
        b(x+1,y+1,z+10,1,1,BLACK)
    else:
        p(x,y,z+3,4,4,RED)
        b(x+1,y+1,z+4,2,2,WHITE)
        b(x+1,y+1,z+7,1,1,RED)
        b(x+1,y+1,z+10,1,1,BLACK)
        p(x+1,y+1,z+13,1,1,RED)

def coast(m,width):
    p,b=m.plate,m.add
    for i in range(0,width,4):
        for j in (0,8):
            p(i,j,0,4,8,AZURE)
    for i in range(2,width-2,4):
        p(i,4,1,4,8,ROCK)
        p(i,12,1,4,2,ROCK)
        b(i,5,2,4,2,GRAY)
        b(i,7,2,4,2,ROCK)
        b(i,9,2,4,2,GRAY)
        b(i,11,2,4,2,ROCK)
    for i in range(0,width-4,4):
        p(i+3,5,5,4,8,SAND)
    for j in (6,10):
        for i in (1,width-2):
            b(i,j,1,1,4,ROCK)
            p(i,j,4,1,3,GRAY)
    for i in range(2,width-2):
        p(i,4,2,1,1,GRAY if i%3 else ROCK)
        if i%3:
            p(i,4,3,1,1,ROCK)
    for i in range(0,width,4):
        p(i,0,1,4,1,SEA if i%8 else BLUE)
        p(i,15,1,4,1,SEA)
        p(i,14,1,4,1,BLUE)
    for i,j,c in ((1,1,WHITE),(6,2,SEA),(2,3,BLUE),(9,2,WHITE),(0,5,WHITE),(11,3,SEA),(5,1,BLUE),(13,1,WHITE)):
        p(i,j,1,2,1,c)
    for j in (6,8,10,12):
        p(width-1,j,1,1,2,SEA if j%4 else WHITE)
    p(2,5,5,1,2,GRAY)

def dock(m,x):
    for i in (x,x+3):
        for j in (1,3):
            m.add(i,j,1,1,1,EARTH)
    for i in (x,x+2):
        m.plate(i,1,4,2,3,EARTH)
    for j in range(1,4):
        m.plate(x,j,5,4,1,TAN)
    for i in (x,x+3):
        m.plate(i,1,6,1,1,EARTH)
        m.plate(i,3,6,1,1,EARTH)

main=Model("harbor-light","Harbor Lighthouse")
coast(main,24)
tower(main,6,7,6,10,True)
cabin(main,14,7,6)
fir(main,4,10,6)
fir(main,12,11,6,False)
fir(main,21,9,6,False)
dock(main,15)
for i,j,c in ((4,6,GREEN),(11,6,GREEN),(13,5,YELLOW),(20,6,GREEN),(18,5,RED),(19,5,YELLOW),(3,7,GREEN),(14,6,WHITE)):
    main.plate(i,j,6,1,1,c)

house=Model("560523","Coastal Cottage")
coast(house,16)
cabin(house,6,7,6)
fir(house,3,10,6)
fir(house,13,9,6,False)
dock(house,7)
for i in (4,6,8,12,13):
    house.plate(i,5,6,1,1,GREEN)

radio=Model("89520","Signal Station")
for x in (0,4):
    radio.plate(x,0,0,4,8,AZURE)
for i in range(4):
    radio.add(2,2*i,1,4,2,ROCK if i%2 else GRAY)
radio.plate(2,0,4,4,8,SAND)
tower(radio,2,2,5,8,False)
for i in (0,7):
    for j in range(0,8,2):
        radio.plate(i,j,1,1,2,SEA)

tug=Model("74123","Harbor Tug")
b,p=tug.add,tug.plate
for i in range(3):
    p(1+4*i,1,0,4,4,BLACK)
for j in (1,3):
    b(0,j,1,4,2,ROCK)
    b(4,j,1,4,2,GRAY)
    b(8,j,1,4,2,ROCK)
    b(12,j,1,2,2,GRAY)
for j in (0,2,4):
    p(0,j,4,8,2,RED)
    p(8,j,4,6,2,RED)
for x in (0,4,8):
    for j in (0,5):
        b(x,j,5,4,1,RED)
for j in (0,2,4):
    b(12,j,5,2,2,RED)
for i in (0,4,8):
    p(i,1,5,4,4,GRAY)
    p(i,1,6,4,4,GRAY)
    p(i,1,7,4,4,ROCK)
for i in (0,1):
    z=8+i*3
    for j in (1,4):
        b(6,j,z,4,1,WHITE)
    for x in (6,9):
        b(x,2,z,1,2,WHITE if i==0 else GLASS)
    b(7,2,z,2,2,GRAY)
p(5,0,14,6,6,BLACK)
b(3,2,8,2,2,RED)
b(3,2,11,2,2,BLACK)
p(3,2,14,2,2,RED)
for i,j in ((10,1),(10,4),(1,1),(1,4)):
    b(i,j,8,1,1,BLACK)
for m in MODELS.values():
    m.save()

def rows(bill):
    return [dict(part=part,color=color,qty=qty) for (part,color),qty in sorted(bill.items()) if qty]

target=rows(main.bill())
hidden=Counter((b['part'],b['color']) for b in main.pieces if b['hidden'])
for item in target:
    qty=hidden[item['part'],item['color']]
    if qty:
        item['hidden']=qty

owned=rows({("3024","72"):8,("3024","71"):5,("3710","1"):3,
            ("3710","3"):3,("3004","0"):2,("3024","14"):2,
            ("3005","0"):4,("3005","4"):2,("3003","2"):4})
offers=[]
def offer(id,name,kind,channel,seller,price,stock,shipping,items):
    offers.append(dict(id=id,name=name,kind=kind,channel=channel,seller=seller,price=price,
                       stock=stock,shipping=shipping,items=items))

for model,price in ((house,1290),(radio,795),(tug,395)):
    offer(model.slug,model.title,"set","Local stores","Harbor Toys",price,1,0,rows(model.bill()))
offer("LIGHT-01","Complete retired kit","set","Marketplace","Collector",10950,1,595,rows(main.bill()))
for i,((part,color),qty) in enumerate(sorted(main.bill().items())):
    x=dict(part=part,color=color,qty=1)
    price=18+(int(part)+int(color))%19
    if part in {"3001","3031","3020","3003","3010","3460"}:
        price+=25
    if part in {"3035","3958","3034","3795"}:
        price+=72
    if color=="33" and part=="3005":
        price=219
    if color=="46":
        price=84
    name=part+" / "+color
    offer("M%03d"%i,name,"loose","Marketplace","Brick Bay",price,qty+3,349,[x])
    offer("P%03d"%i,name,"loose","Pick a Brick","Parts counter",price+5+i%13,qty+10,475,[x])

settings=dict(useOwned=True,useSets=True,useLoose=True,allowHiddenColors=False,inventoryOnly=False,disabledChannels=[])
project=dict(version=1,name=main.title,currency="EUR",catalog="ldraw",target=target,
             model=(OUT/'harbor-light.ldr').read_text(encoding='utf-8'),owned=owned,offers=offers,settings=settings)
(OUT/"demo.json").write_text(json.dumps(project,indent=2)+"\n",encoding="utf-8",newline="\n")
for filename,data in [("target",target),("owned",owned)]:
    with (OUT/(filename+".csv")).open("w",newline="",encoding="utf-8") as f:
        writer=csv.writer(f,lineterminator="\n")
        writer.writerow(["catalog","part","color","qty","hidden"])
        for x in data:
            writer.writerow(["ldraw",x["part"],x["color"],x["qty"],x.get("hidden",0)])
with (OUT/"set-prices.csv").open("w",newline="",encoding="utf-8") as f:
    writer=csv.writer(f,lineterminator="\n")
    writer.writerow("file set_num id name channel seller price stock shipping currency".split())
    for o in offers[:3]:
        writer.writerow([o["id"]+".ldr",o["id"],o["id"],o["name"],o["channel"],o["seller"],
                         "%.2f"%(o["price"]/100),o["stock"],"%.2f"%(o["shipping"]/100),"EUR"])
for filename in ["offers","loose"]:
    with (OUT/(filename+".csv")).open("w",newline="",encoding="utf-8") as f:
        writer=csv.writer(f,lineterminator="\n")
        writer.writerow("catalog currency kind id name channel seller price stock shipping part color qty".split())
        for o in offers:
            if filename=="loose" and o["kind"]!="loose":
                continue
            for x in o["items"]:
                writer.writerow(["ldraw","EUR",o["kind"],o["id"],o["name"],o["channel"],o["seller"],
                  "%.2f"%(o["price"]/100),o["stock"],"%.2f"%(o["shipping"]/100),x["part"],x["color"],x["qty"]])
