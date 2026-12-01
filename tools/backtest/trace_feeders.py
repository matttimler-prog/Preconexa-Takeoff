# Experimental: shortest-path auto-trace through the colored conduit linework of a plan page, scored against hand-traced feeders.
# Inputs (built from the Block 3 E202/plan PDFs): segs.pkl, feeder_pts.json, rows.json. Usage: python3 trace_feeders.py JOIN_TOLERANCE_PT
import pickle,json,math,heapq,collections,sys
segs=pickle.load(open('segs.pkl','rb')); pts=json.load(open('feeder_pts.json')); rows={r['id']:r for r in json.load(open('rows.json'))}
COL={(0.0,0.5,0.0),(0.0,0.0,1.0),(1.0,0.5,0.0),(1.0,0.0,0.0)}
S=[s for s in segs if tuple(s[4]) in COL and math.hypot(s[2]-s[0],s[3]-s[1])>0.5]
Q=float(sys.argv[1]) if len(sys.argv)>1 else 2.0
key=lambda x,y:(round(x/Q),round(y/Q))
adj=collections.defaultdict(list); xy={}
for x0,y0,x1,y1,c,w in S:
    a,b=key(x0,y0),key(x1,y1); xy.setdefault(a,(x0,y0)); xy.setdefault(b,(x1,y1))
    if a==b: continue
    L=math.hypot(x1-x0,y1-y0); adj[a].append((b,L)); adj[b].append((a,L))
# connect T-junctions: endpoint near interior of another segment -> add node edge
G=collections.defaultdict(list)
for i,s in enumerate(S):
    for gx in range(int(min(s[0],s[2])//30),int(max(s[0],s[2])//30)+1):
        for gy in range(int(min(s[1],s[3])//30),int(max(s[1],s[3])//30)+1): G[(gx,gy)].append(i)
def proj(px,py,s):
    x0,y0,x1,y1=s[:4]; dx,dy=x1-x0,y1-y0; L=dx*dx+dy*dy; t=0 if L==0 else max(0,min(1,((px-x0)*dx+(py-y0)*dy)/L)); return t,math.hypot(px-(x0+t*dx),py-(y0+t*dy))
for n,(px,py) in list(xy.items()):
    for i in G.get((int(px//30),int(py//30)),[]):
        s=S[i]; t,d=proj(px,py,s)
        if d<=Q*0.75 and 0.02<t<0.98:
            a,b=key(s[0],s[1]),key(s[2],s[3])
            if n in(a,b): continue
            for m in(a,b):
                L=math.hypot(xy[m][0]-px,xy[m][1]-py); adj[n].append((m,L)); adj[m].append((n,L))
nodes=list(xy)
NG=collections.defaultdict(list)
for n in nodes: NG[(int(xy[n][0]//30),int(xy[n][1]//30))].append(n)
def snap(p,R=60):
    best=None
    for gx in range(int(p[0]//30)-1,int(p[0]//30)+2):
        for gy in range(int(p[1]//30)-1,int(p[1]//30)+2):
            for n in NG.get((gx,gy),[]):
                d=math.hypot(xy[n][0]-p[0],xy[n][1]-p[1])
                if d<R and (not best or d<best[0]): best=(d,n)
    return best
def dij(a,b,cap):
    dist={a:0}; h=[(0,a)]
    while h:
        d,u=heapq.heappop(h)
        if u==b: return d
        if d>dist[u] or d>cap: continue
        for v,L in adj[u]:
            nd=d+L
            if nd<dist.get(v,1e18): dist[v]=nd; heapq.heappush(h,(nd,v))
    return None
auto=[];ref=[];info=[]
for k,v in pts.items():
    hand=rows[k]['ft'] if rows[k]['ft'] is not None else {'F1214':3,'F1215':3,'F1398':317,'F1399':343}[k]
    a,b=snap(v[0]),snap(v[-1])
    if hand<10: info.append((k,'short',hand)); continue
    if not a or not b: info.append((k,'no-snap',hand)); continue
    cap=hand/0.2222*1.6
    d=dij(a[1],b[1],cap)
    if d is None: info.append((k,'no-path',hand)); continue
    auto.append({'id':k,'ft':round((d+a[0]+b[0])*0.22222,1)}); ref.append({'id':k,'ft':hand})
json.dump(auto,open('tauto.json','w'));json.dump(ref,open('tref.json','w'))
print('Q',Q,'segments',len(S),'traced',len(auto),'of',len(pts)); print([i for i in info])
