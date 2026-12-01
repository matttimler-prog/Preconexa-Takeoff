"""Finds parallel runs (two pipes of one feeder): same color, start together, end together, run side by side the whole way,
and covered by ONE callout (same SOURCE/LOAD). Works on routed runs from reader.py."""
import json,math,collections
def pts_between(P,Q,n=40):
    # mean and spread of the distance from samples along P to polyline Q
    def dist(p,Q):
        best=1e18
        for a,b in zip(Q,Q[1:]):
            dx,dy=b[0]-a[0],b[1]-a[1]; L=dx*dx+dy*dy; t=0 if L==0 else max(0,min(1,((p[0]-a[0])*dx+(p[1]-a[1])*dy)/L)); best=min(best,math.hypot(p[0]-(a[0]+t*dx),p[1]-(a[1]+t*dy)))
        return best
    # resample P
    tot=[0]
    for a,b in zip(P,P[1:]): tot.append(tot[-1]+math.hypot(b[0]-a[0],b[1]-a[1]))
    if tot[-1]==0: return None
    ds=[]
    for k in range(n+1):
        t=tot[-1]*k/n; i=max(j for j in range(len(tot)) if tot[j]<=t); i=min(i,len(P)-2)
        seg=tot[i+1]-tot[i]; u=0 if seg==0 else (t-tot[i])/seg
        p=(P[i][0]+u*(P[i+1][0]-P[i][0]),P[i][1]+u*(P[i+1][1]-P[i][1])); ds.append(dist(p,Q))
    m=sum(ds)/len(ds); return m,max(ds)
def find_pairs(runs,ends_tol=18,sep_max=20,len_tol=0.03,callout_key=None):
    out=[]
    for i,a in enumerate(runs):
        for b in runs[i+1:]:
            if a['color']!=b['color']: continue
            if callout_key and callout_key(a)!=callout_key(b): continue      # one callout covers both
            pa,pb=a['pts'],b['pts']
            d_same=math.hypot(pa[0][0]-pb[0][0],pa[0][1]-pb[0][1])+math.hypot(pa[-1][0]-pb[-1][0],pa[-1][1]-pb[-1][1])
            d_swap=math.hypot(pa[0][0]-pb[-1][0],pa[0][1]-pb[-1][1])+math.hypot(pa[-1][0]-pb[0][0],pa[-1][1]-pb[0][1])
            if min(d_same,d_swap)>2*ends_tol: continue
            if abs(a['ft']-b['ft'])>len_tol*max(a['ft'],b['ft'])+1: continue
            r=pts_between(pa,pb); r2=pts_between(pb,pa)
            if not r or not r2: continue
            if max(r[0],r2[0])<=sep_max and max(r[1],r2[1])<=sep_max*2: out.append((a['id'],b['id'],round(max(r[0],r2[0]),1)))
            elif callout_key and min(d_same,d_swap)<=2*ends_tol and abs(a['ft']-b['ft'])<=0.01*max(a['ft'],b['ft'])+1: out.append((a['id'],b['id'],-1))   # same ends, same length, same callout, but equal-length alternative routes: probable pair
    return out
if __name__=='__main__':
    runs=json.load(open('/tmp/bt/rres.json')); F=json.load(open('/tmp/bt/F.json'))
    truth={tuple(sorted((k,k.replace(' A',' B')))) for k in F if k.endswith(' A')}
    print('true pairs',len(truth))
    for label,ck in (('geometry only',None),('geometry + same callout',lambda r:(F[r['id']]['src'],F[r['id']]['dst']))):
        got=find_pairs(runs,callout_key=ck); gs={tuple(sorted((a,b))) for a,b,_ in got}
        inr={r['id'] for r in runs}; tr={t for t in truth if t[0] in inr and t[1] in inr}
        prob={(a,b) for a,b,s_ in got if s_==-1}; print(f'{label}: found {len(gs)} pair(s) ({len(prob)} flagged probable because the route was ambiguous); correct {len(gs&tr)} of {len(tr)} routable true pairs; false pairs {sorted(gs-truth)}; missed {sorted(tr-gs)}')
