import re, json, sys
txt=open('/tmp/rb/cur.txt').read()
C=['BI','PD','UMBI','UMPD','MED','COMP','COLL']
def rows(pattern, text):
    return re.findall(pattern, text, re.M)
out={}
# driver class M0..M70 S0..S70
dc={}
for k,*v in rows(r'^\s*([MS]\d{1,2})\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*$', txt):
    dc.setdefault(k,[float(x) for x in v])
out['driverClass']=dc
# zip bands: 5-digit zip + 14 ints
zb={}
for m in rows(r'^\s*(9\d{4})((?:\s+\d{1,2}){14})\s*$', txt):
    z=m[0]; vals=[int(x) for x in m[1].split()]
    zb.setdefault(z,vals)
out['zipBands']=zb
def section(start,end):
    i=txt.index(start); j=txt.index(end,i); return txt[i:j]
num=r'([\d.]+)'
def table(sec, keypat, n=7):
    r={}
    for m in re.findall(r'^\s*'+keypat+r'((?:\s+[\d.]+){%d})\s*$'%n, sec, re.M):
        r[m[0].strip()]=[float(x) for x in m[1].split()]
    return r
out['frequency']=table(section('Frequency Bands and Factors','Severity Bands and Factors'), r'(\d{1,2})')
out['severity']=table(section('Severity Bands and Factors','Vehicle Type Indicator'), r'(\d{1,2})')
vt=section('Vehicle Type Indicators','Symbol Factors')
out['vehicleType']={m[0]:[float(x) for x in m[1].split()] for m in re.findall(r'\s([CSTUVWZ])((?:\s+[\d.]+){7})\s*$', vt, re.M)}
out['symbol']=table(section('Symbol Factors','Limits and Deductible'), r'(\d{1,2})')
mil=section('Mileage Band Factors','VIOLATION AGING')
out['mileage']=[{'from':int(m[0]),'to':(int(m[1]) if m[1] else None),'f':[float(x) for x in m[2].split()]} for m in re.findall(r'^\s*(\d+)(?:-(\d+)|\+)\s+\d+((?:\s+[\d.]+){7})\s*$', mil, re.M)]
pts=section('POINTS FACTORS','Driver Vehicle Exposure')
out['points']=table(pts, r'(\d{1,2}\+?)')
dve=section('Driver Vehicle Exposure Factors','Model Year Factors')
out['dve']={m[0]:[float(x) for x in m[1].split()] for m in re.findall(r'#V=([^\s]+)((?:\s+[\d.]+){7})\s*$', dve, re.M)}
my=section('Model Year Factors','Discounts and Surcharges')
myr={}
for m in re.findall(r'^\s*(\d{4})(?: and prior)?((?:\s+[\d.]+){7})\s*$', my, re.M):
    myr[m[0]]=[float(x) for x in m[1].split()]
out['modelYear']=myr
# violation aging tables: three blocks
va=txt[txt.index('VIOLATION AGING'):txt.index('POINTS FACTORS')]
blocks=va.split('VIOLATION AGING')[1:]
names=['major','minor','dui']
out['aging']={}
for name,b in zip(names,blocks):
    out['aging'][name]={''.join(m[:3]):[float(x) for x in m[3].split()] for m in re.findall(r'^\s*(\d)\s+(\d)\s+(\d)((?:\s+[\d.]+){7})\s*$', b, re.M)}
json.dump(out,open(sys.argv[1],'w'))
for k,v in out.items(): print(k, len(v) if hasattr(v,'__len__') else v)
print(out['aging']['major'].get('000'), out['aging']['minor'].get('000'), out['aging']['dui'].get('000'))
print(len(out['driverClass']), sorted(out['driverClass'])[:3], out['dve'])
