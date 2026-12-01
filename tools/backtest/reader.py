# Experimental reader (stores route points for pair detection). Needs inputs in /tmp/bt; see docstring.
"""Experimental conduit-run reader for a multi-page plan set (one area broken into pages).
 1. registers pages 2-5 (2x segments) onto the overall sheet using grid-line labels
 2. merges colored linework from all pages into one network per pipe color (no T-joins; bends = L-corners; gaps = passes under)
 3. reads SOURCE/LOAD callouts and equipment tags to find a run's end points and anchor points
 4. two-way search with save points: grows from both ends, bridges the nearest dangling ends where it gets stuck (page edge or crossing)
 5. compares candidate routes (colors) on label anchors, end-point fit, straightness and bends, and keeps the most sensible
Usage: python3 reader.py [use_hand_ends]
"""
import pickle,json,math,heapq,collections,re,sys,glob,statistics
import fitz
FEET=1/4.5
P=glob.glob('/mnt/user-data/attachments/*/*Power_-_Floor_Plan*Block_3.pdf')[0]
COL={(0.0,0.5,0.0):'green',(0.0,0.0,1.0):'blue',(1.0,0.5,0.0):'orange',(1.0,0.0,0.0):'red'}
W=json.load(open('/tmp/bt/allwords.json')); W={int(k):v for k,v in W.items()}
F=json.load(open('/tmp/bt/F.json')); feeder_pts=json.load(open('/tmp/bt/feeder_pts.json')); rows={r['id']:r for r in json.load(open('/tmp/bt/rows.json'))}
# ---------- 1. registration by grid labels ----------
GP=re.compile(r'^([A-Z]\.\d(\.\d)?|\d\.\d{2}(\.\d)?)$')
def grid(words):
    d={}
    for x0,y0,x1,y1,t in words:
        if GP.match(t): d.setdefault(t,[]).append(((x0+x1)/2,(y0+y1)/2))
    cols={k:min(v,key=lambda p:p[1])[0] for k,v in d.items() if k[0].isdigit()}   # top-most bubble gives x
    rws={k:min(v,key=lambda p:p[0])[1] for k,v in d.items() if k[0].isalpha()}    # left-most bubble gives y
    return cols,rws
g1=grid(W[1]); REG={1:(1,0,0),6:(1,0,0),7:(1,0,0),8:(1,0,0)}
for pg in (2,3,4,5):
    c,r=grid(W[pg]); out=[]
    for idx,g in ((0,g1[0]),(1,g1[1])):
        d=c if idx==0 else r
        ks=[k for k in d if k in g and k not in('0.06','0.07','3.10','3.11','C.1.1')]
        offs=[d[k]-2*g[k] for k in ks]
        out.append((statistics.median(offs),len(ks),max(abs(o-statistics.median(offs)) for o in offs)))
    REG[pg]=(2,out[0][0],out[1][0]); print('page',pg,'registered on',out[0][1],'x-lines and',out[1][1],'y-lines; residual',round(out[0][2],1),round(out[1][2],1))
def to_global(pg,x,y):
    s,ox,oy=REG[pg]; return ((x-ox)/s,(y-oy)/s)
# ---------- 2. network ----------
d=fitz.open(P); SEG=collections.defaultdict(list); PAGEBOX={}
def curve(it):
    p0,p1,p2,p3=it[1],it[2],it[3],it[4]; prev=(p0.x,p0.y); o=[]
    for i in range(1,5):
        t=i/4;u=1-t; x=u**3*p0.x+3*u*u*t*p1.x+3*u*t*t*p2.x+t**3*p3.x; y=u**3*p0.y+3*u*u*t*p1.y+3*u*t*t*p2.y+t**3*p3.y; o.append((prev,(x,y))); prev=(x,y)
    return o
pages_for_net=(1,2,3,4,5,6,7,8)
for pg in pages_for_net:
    pgobj=d[pg-1]; xs=[];ys=[]
    for p in pgobj.get_drawings():
        col=tuple(round(x,2) for x in (p.get('color') or p.get('fill') or ()))
        if col not in COL: continue
        for it in p['items']:
            if it[0]=='l': seg=[((it[1].x,it[1].y),(it[2].x,it[2].y))]
            elif it[0]=='c': seg=curve(it)
            else: continue
            for a,b in seg:
                A=to_global(pg,*a); B=to_global(pg,*b); SEG[COL[col]].append((A[0],A[1],B[0],B[1],pg)); xs+=[A[0],B[0]]; ys+=[A[1],B[1]]
    PAGEBOX[pg]=(min(xs),min(ys),max(xs),max(ys))
print({c:len(s) for c,s in SEG.items()})
Q=0.6
key=lambda x,y:(round(x/Q),round(y/Q))
def build(S,GAP=8.0,EXT=60.0,TOL=3.0):
    adj=collections.defaultdict(list); xy={}; dirv=collections.defaultdict(list)
    for x0,y0,x1,y1,pg in S:
        L=math.hypot(x1-x0,y1-y0)
        if L<0.05: continue
        a,b=key(x0,y0),key(x1,y1); xy.setdefault(a,(x0,y0)); xy.setdefault(b,(x1,y1))
        if a==b: continue
        adj[a].append((b,L)); adj[b].append((a,L)); dirv[a].append(((x1-x0)/L,(y1-y0)/L)); dirv[b].append(((x0-x1)/L,(y0-y1)/L))
    ends=[n for n in adj if len(adj[n])==1]
    grd=collections.defaultdict(list)
    for n in ends: grd[(int(xy[n][0]//GAP),int(xy[n][1]//GAP))].append(n)
    for n in ends:                                     # a line that passes under another line
        px,py=xy[n]; dx,dy=dirv[n][0]
        for gx in range(int(px//GAP)-1,int(px//GAP)+2):
            for gy in range(int(py//GAP)-1,int(py//GAP)+2):
                for m in grd.get((gx,gy),[]):
                    if m<=n: continue
                    qx,qy=xy[m]; dd=math.hypot(qx-px,qy-py)
                    if dd<0.3 or dd>GAP: continue
                    ux,uy=(qx-px)/dd,(qy-py)/dd; mx,my=dirv[m][0]
                    if dx*ux+dy*uy>0.94 and mx*(-ux)+my*(-uy)>0.94: adj[n].append((m,dd)); adj[m].append((n,dd))
    LONG=[(s[0],s[1],s[2],s[3]) for s in S if math.hypot(s[2]-s[0],s[3]-s[1])>=8]
    H=[l for l in LONG if abs(l[1]-l[3])<0.3]; V=[l for l in LONG if abs(l[0]-l[2])<0.3]
    vg=collections.defaultdict(list)
    for v in V: vg[int(v[0]//EXT)].append(v)
    for h in H:                                        # 90 bends: extensions meet at an L, never at a T
        hx0,hx1=min(h[0],h[2]),max(h[0],h[2]); hy=h[1]
        for end,ex in (('l',hx0),('r',hx1)):
            for gx in (int(ex//EXT)-1,int(ex//EXT),int(ex//EXT)+1):
                for v in vg.get(gx,[]):
                    vx=v[0]; vy0,vy1=min(v[1],v[3]),max(v[1],v[3])
                    if abs(vx-ex)>EXT or min(abs(vy0-hy),abs(vy1-hy))>EXT: continue
                    if (end=='l' and hx0<vx-TOL) or (end=='r' and hx1>vx+TOL): continue
                    if vy0<hy-TOL and vy1>hy+TOL: continue
                    vv=(vx,vy0 if abs(vy0-hy)<abs(vy1-hy) else vy1)
                    a=key(ex,hy); b=key(*vv); xy.setdefault(a,(ex,hy)); xy.setdefault(b,vv)
                    dd=math.hypot(xy[a][0]-xy[b][0],xy[a][1]-xy[b][1])
                    if a!=b: adj[a].append((b,dd)); adj[b].append((a,dd))
    NG=collections.defaultdict(list)
    for n in xy:
        if adj[n]: NG[(int(xy[n][0]//30),int(xy[n][1]//30))].append(n)
    dang=[n for n in adj if len(adj[n])==1]
    return dict(adj=adj,xy=xy,NG=NG,dang=dang,dirv=dirv)
NET={c:build(S) for c,S in SEG.items()}
print({c:(len(n['xy']),len(n['dang'])) for c,n in NET.items()})
def nearest(net,p,R):
    best=None
    for gx in range(int(p[0]//30)-int(R//30)-1,int(p[0]//30)+int(R//30)+2):
        for gy in range(int(p[1]//30)-int(R//30)-1,int(p[1]//30)+int(R//30)+2):
            for n in net['NG'].get((gx,gy),[]):
                dd=math.hypot(net['xy'][n][0]-p[0],net['xy'][n][1]-p[1])
                if dd<R and (not best or dd<best[0]): best=(dd,n)
    return best
# ---------- 4. two-way search with save points ----------
def grow(net,s,cap):
    dist={s:0}; par={s:None}; h=[(0,s)]
    while h:
        dd,u=heapq.heappop(h)
        if dd>dist[u] or dd>cap: continue
        for v,L in net['adj'][u]:
            nd=dd+L
            if nd<dist.get(v,1e18): dist[v]=nd; par[v]=u; heapq.heappush(h,(nd,v))
    return dist,par
def route(net,a,b,cap=4500,bridge=160.0):
    da,pa=grow(net,a,cap)
    if b in da: return da[b],pa,b,None
    db,pb=grow(net,b,cap)
    # save points: from both sides pick the closest pair of dangling ends that point at each other (page edge / crossing)
    best=None; xy=net['xy']; gridb=collections.defaultdict(list)
    for n in db:
        if len(net['adj'][n])==1: gridb[(int(xy[n][0]//bridge),int(xy[n][1]//bridge))].append(n)
    for n in da:
        if len(net['adj'][n])!=1: continue
        px,py=xy[n]; dx,dy=net['dirv'][n][0]
        for gx in range(int(px//bridge)-1,int(px//bridge)+2):
            for gy in range(int(py//bridge)-1,int(py//bridge)+2):
                for m in gridb.get((gx,gy),[]):
                    qx,qy=xy[m]; dd=math.hypot(qx-px,qy-py)
                    if dd<0.3 or dd>bridge: continue
                    ux,uy=(qx-px)/dd,(qy-py)/dd; mx,my=net['dirv'][m][0]
                    if dx*ux+dy*uy>0.8 and mx*(-ux)+my*(-uy)>0.8:
                        tot=da[n]+dd+db[m]
                        if not best or tot<best[0]: best=(tot,n,m,dd)
    if not best: return None
    return best[0],pa,b,(best[1],best[2],best[3],pb)
def polyline(net,pa,tgt,br):
    pts=[]; 
    if br is None:
        u=tgt
        while u is not None: pts.append(net['xy'][u]); u=pa[u]
        return pts[::-1]
    n,m,dd,pb=br; u=n
    while u is not None: pts.append(net['xy'][u]); u=pa[u]
    pts=pts[::-1]; u=m
    while u is not None: pts.append(net['xy'][u]); u=pb[u]
    return pts
# ---------- 3. labels: end points and anchors ----------
def word_pos(name,pgs=range(1,9),standalone=True):
    out=[]
    for pg in pgs:
        for x0,y0,x1,y1,t in W[pg]:
            if t==name: out.append(to_global(pg,(x0+x1)/2,(y0+y1)/2))
    return out
def anchors(src,dst):
    out=[]
    for pg in range(1,9):
        ws=W[pg]
        for i,(x0,y0,x1,y1,t) in enumerate(ws):
            if t=='SOURCE:'+src:
                for x0b,y0b,x1b,y1b,tb in ws:
                    if tb=='LOAD:'+dst and 0<y0b-y0<20 and abs((x0b+x1b)/2-(x0+x1)/2)<80: out.append(to_global(pg,(x0+x1)/2,(y0+y1)/2)); break
    return out
def poly_len(pts): return sum(math.hypot(b[0]-a[0],b[1]-a[1]) for a,b in zip(pts,pts[1:]))
def dist_to_poly(p,pts):
    best=1e18
    for a,b in zip(pts,pts[1:]):
        dx,dy=b[0]-a[0],b[1]-a[1]; L=dx*dx+dy*dy; t=0 if L==0 else max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)); best=min(best,math.hypot(p[0]-(a[0]+t*dx),p[1]-(a[1]+t*dy)))
    return best
def bends(pts):
    n=0
    for a,b,c in zip(pts,pts[1:],pts[2:]):
        v1=(b[0]-a[0],b[1]-a[1]); v2=(c[0]-b[0],c[1]-b[1]); l1=math.hypot(*v1); l2=math.hypot(*v2)
        if l1>3 and l2>3 and abs(v1[0]*v2[1]-v1[1]*v2[0])/(l1*l2)>0.7: n+=1
    return n
HAND=len(sys.argv)>1 and sys.argv[1]=='hand'
def knear(net,p,R,k=6,sep=6.0):
    c=[]
    for gx in range(int(p[0]//30)-int(R//30)-1,int(p[0]//30)+int(R//30)+2):
        for gy in range(int(p[1]//30)-int(R//30)-1,int(p[1]//30)+int(R//30)+2):
            for n in net['NG'].get((gx,gy),[]):
                dd=math.hypot(net['xy'][n][0]-p[0],net['xy'][n][1]-p[1])
                if dd<R: c.append((dd,n))
    c.sort(); out=[]
    for dd,n in c:
        if all(math.hypot(net['xy'][n][0]-net['xy'][m][0],net['xy'][n][1]-net['xy'][m][1])>sep for _,m in out): out.append((dd,n))
        if len(out)>=k: break
    return out
def ends_from_labels(info):
    dp=[p for p in word_pos(info['dst']) if p[0]<3000]; anc=anchors(info['src'],info['dst']); anc=[q for q in anc if q[0]<3000]
    if not dp and not anc: return None
    if dp: B=dp[0]; kind='load tag + callouts'
    else:  B=None; kind='callouts only'
    return B,anc,kind
res=[]; why=collections.Counter()
for fid,info in F.items():
    hand=rows[fid]['ft'] if rows[fid]['ft'] is not None else {'F1214':3,'F1215':3,'F1398':317,'F1399':343}[fid]
    if hand<10: continue
    hp=feeder_pts[fid]; anc=anchors(info['src'],info['dst'])
    if HAND: A,B,kind=hp[0],hp[-1],'hand'
    else:
        e=ends_from_labels(info)
        if not e or e[0] is None: why['no load tag']+=1; continue
        B,anc,kind=e
        far=max(anc,key=lambda q:math.hypot(q[0]-B[0],q[1]-B[1])) if anc else None
        A=None
    cands=[]
    for c,net in NET.items():
        sb=knear(net,B,150)
        if not sb: continue
        for db_,b in sb:
            dist,par=grow(net,b,4500)                       # grow from the load end first
            if HAND:
                starts=[(da_,a) for da_,a in knear(net,A,150)]
            else:                                           # source end: far dangling end of this pipe, in the direction of the farthest callout
                tgt=far if far else (B[0]+1500,B[1])
                starts=[(0,n) for n in dist if len(net['adj'][n])==1 and math.hypot(net['xy'][n][0]-tgt[0],net['xy'][n][1]-tgt[1])<400]
                starts=sorted(starts,key=lambda t:-math.hypot(net['xy'][t[1]][0]-B[0],net['xy'][t[1]][1]-B[1]))[:6]
            for da_,a in starts:
                if a not in dist: continue
                pts=[];u=a
                while u is not None: pts.append(net['xy'][u]); u=par[u]
                tot=dist[a]; Aa=net['xy'][a]
                straight=math.hypot(Aa[0]-B[0],Aa[1]-B[1])
                cov=sum(1 for q in anc if dist_to_poly(q,pts)<40)/len(anc) if anc else 0.5
                ratio=tot/max(straight,1)
                score=cov*3 - (da_+db_)/100 - 2*max(0,ratio-1.3) - 0.02*bends(pts)
                cands.append((score,c,tot+da_+db_,cov,False,pts))
    if not cands: why['no route']+=1; continue
    cands.sort(reverse=True); best=cands[0]
    res.append(dict(id=fid,ft=round(best[2]*FEET,1),hand=hand,color=best[1],cov=best[3],bridged=best[4],kind=kind,ncand=len(cands),pts=[(round(p[0],1),round(p[1],1)) for p in best[5][::4]]+[(round(best[5][-1][0],1),round(best[5][-1][1],1))]))
print('attempted',len([1 for f in F if (rows[f]['ft'] or 99)>=10]),'routed',len(res),dict(why))
json.dump([{'id':r['id'],'ft':r['ft']} for r in res],open('/tmp/bt/rauto.json','w')); json.dump([{'id':r['id'],'ft':r['hand']} for r in res],open('/tmp/bt/rref.json','w')); json.dump(res,open('/tmp/bt/rres.json','w'))
print('end points from:',dict(collections.Counter(r['kind'] for r in res)),'| bridged:',sum(r['bridged'] for r in res),'| anchors >=50%:',sum(1 for r in res if r['cov']>=0.5))
