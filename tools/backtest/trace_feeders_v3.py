# Experimental v3: per-color networks from the single-color copy pages, L-corner (bend) joins, no T-joins. Usage: python3 trace_feeders_v3.py GAP_PT SNAP_PT
import pickle,json,math,heapq,collections,sys
segs=pickle.load(open('segs3.pkl','rb')); pts=json.load(open('feeder_pts.json')); rows={r['id']:r for r in json.load(open('rows.json'))}
Q=0.6; GAP=float(sys.argv[1]) if len(sys.argv)>1 else 8.0; R=float(sys.argv[2]) if len(sys.argv)>2 else 40.0
key=lambda x,y:(round(x/Q),round(y/Q))
byc=collections.defaultdict(list)
for s in segs:
    if math.hypot(s[2]-s[0],s[3]-s[1])>0.05: byc[s[4]].append(s)
def build(S):
    adj=collections.defaultdict(list); xy={}; dirv=collections.defaultdict(list)
    for x0,y0,x1,y1,c in S:
        a,b=key(x0,y0),key(x1,y1); xy.setdefault(a,(x0,y0)); xy.setdefault(b,(x1,y1))
        if a==b: continue
        L=math.hypot(x1-x0,y1-y0); adj[a].append((b,L)); adj[b].append((a,L))
        dirv[a].append(((x1-x0)/L,(y1-y0)/L)); dirv[b].append(((x0-x1)/L,(y0-y1)/L))
    # bridge gaps between dangling ends that point at each other (a line passing under another line)
    ends=[n for n in adj if len(adj[n])==1]
    grid=collections.defaultdict(list)
    for n in ends: grid[(int(xy[n][0]//GAP),int(xy[n][1]//GAP))].append(n)
    nb=0
    for n in ends:
        px,py=xy[n]; dx,dy=dirv[n][0]  # direction pointing out of the dangling end
        for gx in range(int(px//GAP)-1,int(px//GAP)+2):
            for gy in range(int(py//GAP)-1,int(py//GAP)+2):
                for m in grid.get((gx,gy),[]):
                    if m<=n: continue
                    qx,qy=xy[m]; d=math.hypot(qx-px,qy-py)
                    if d<0.3 or d>GAP: continue
                    ux,uy=(qx-px)/d,(qy-py)/d; mx,my=dirv[m][0]
                    if dx*ux+dy*uy>0.94 and mx*(-ux)+my*(-uy)>0.94:
                        adj[n].append((m,d)); adj[m].append((n,d)); nb+=1

    # L-corners: two long lines of this color whose extensions meet near BOTH of their ends (a 90 bend). T-joins are never made.
    LONG=[(x0,y0,x1,y1) for x0,y0,x1,y1,c in S if math.hypot(x1-x0,y1-y0)>=8]
    H=[l for l in LONG if abs(l[1]-l[3])<0.3]; V=[l for l in LONG if abs(l[0]-l[2])<0.3]
    EXT=60.0; TOL=3.0
    vg=collections.defaultdict(list)
    for v in V: vg[int(v[0]//EXT)].append(v)
    nl=0
    for h in H:
        hx0,hx1=min(h[0],h[2]),max(h[0],h[2]); hy=h[1]
        for end,ex in (('l',hx0),('r',hx1)):
            for gx in (int(ex//EXT)-1,int(ex//EXT),int(ex//EXT)+1):
                for v in vg.get(gx,[]):
                    vx=v[0]; vy0,vy1=min(v[1],v[3]),max(v[1],v[3])
                    if abs(vx-ex)>EXT: continue
                    # corner is (vx,hy): h must end near vx (within EXT), v must end near hy
                    dv=min(abs(vy0-hy),abs(vy1-hy))
                    if dv>EXT: continue
                    # the horizontal must not already extend past the vertical (that would be a T/crossing)
                    if (end=='l' and hx0<vx-TOL) or (end=='r' and hx1>vx+TOL): continue
                    if vy0<hy-TOL and vy1>hy+TOL: continue
                    a=key(ex,hy); b=key(vx,vy0 if abs(vy0-hy)<abs(vy1-hy) else vy1)
                    xy.setdefault(a,(ex,hy)); xy.setdefault(b,(vx,vy0 if abs(vy0-hy)<abs(vy1-hy) else vy1))
                    d=math.hypot(xy[a][0]-xy[b][0],xy[a][1]-xy[b][1])
                    if a!=b: adj[a].append((b,d)); adj[b].append((a,d)); nl+=1
    nb+=nl
    NG=collections.defaultdict(list)
    for n in xy: NG[(int(xy[n][0]//30),int(xy[n][1]//30))].append(n)
    return adj,xy,NG,nb
G={c:build(S) for c,S in byc.items()}
print({c:(len(g[1]),g[3]) for c,g in G.items()})
def snap(g,p):
    adj,xy,NG,_=g; best=None
    for gx in range(int(p[0]//30)-2,int(p[0]//30)+3):
        for gy in range(int(p[1]//30)-2,int(p[1]//30)+3):
            for n in NG.get((gx,gy),[]):
                if not adj[n]: continue
                d=math.hypot(xy[n][0]-p[0],xy[n][1]-p[1])
                if d<R and (not best or d<best[0]): best=(d,n)
    return best
def dij(adj,a,b,cap):
    dist={a:0}; h=[(0,a)]
    while h:
        d,u=heapq.heappop(h)
        if u==b: return d
        if d>dist[u] or d>cap: continue
        for v,L in adj[u]:
            nd=d+L
            if nd<dist.get(v,1e18): dist[v]=nd; heapq.heappush(h,(nd,v))
    return None
auto=[];ref=[];fails=[]
for k,v in pts.items():
    hand=rows[k]['ft'] if rows[k]['ft'] is not None else {'F1214':3,'F1215':3,'F1398':317,'F1399':343}[k]
    if hand<10: continue
    cands=[]
    for c,g in G.items():
        a,b=snap(g,v[0]),snap(g,v[-1])
        if not a or not b: continue
        d=dij(g[0],a[1],b[1],4000)   # cap in pts, independent of the hand length
        if d is not None: cands.append((a[0]+b[0],c,(d+a[0]+b[0])*0.22222))
    if not cands: fails.append(k); continue
    cands.sort(); auto.append({'id':k,'ft':round(cands[0][2],1)}); ref.append({'id':k,'ft':hand})
json.dump(auto,open('tauto.json','w'));json.dump(ref,open('tref.json','w'))
print('traced',len(auto),'of',sum(1 for k in pts if (rows[k]['ft'] or 99)>=10)); print('failed',fails)

