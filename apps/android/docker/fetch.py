"""Downloads what check.sh needs (Robolectric, JUnit and Android's own code) into a folder: python fetch.py <folder>
Plain downloads from Google's public copy of Maven Central and its own repository, each checked against its published SHA-1."""
import hashlib, os, re, sys, urllib.request as net, xml.etree.ElementTree as ET
from concurrent.futures import ThreadPoolExecutor

OUT = sys.argv[1]
REPOS = ['https://maven-central.storage-download.googleapis.com/maven2/', 'https://dl.google.com/dl/android/maven2/']
START = [('org.robolectric', 'robolectric', '4.14.1'), ('junit', 'junit', '4.13.2')]
ANDROID = [('org.robolectric', 'android-all-instrumented', '14-robolectric-10818077-i7'), ('org.robolectric', 'android-all-instrumented', '15-robolectric-12650502-i7'), ('org.robolectric', 'android-all', '14-robolectric-10818077')]

def get(path):
    for repo in REPOS:
        for _ in range(3):
            try: return net.urlopen(repo + path, timeout=60).read()
            except Exception as e:
                if getattr(e, 'code', 0) in (403, 404): break
    return None
def path(g, a, v, ext): return f"{g.replace('.', '/')}/{a}/{v}/{a}-{v}.{ext}"

def pom(g, a, v):
    """(packaging, dependencies) with versions filled in from properties, the parent and imported lists."""
    raw = get(path(g, a, v, 'pom'))
    if raw is None: raise SystemExit(f'Not found: {g}:{a}:{v}')
    x = ET.fromstring(re.sub(rb'\sxmlns="[^"]+"', b'', raw, count=1))
    props, managed = {}, {}
    p = x.find('parent')
    if p is not None: _, _, props, managed = pom(*(p.findtext(k).strip() for k in ('groupId', 'artifactId', 'version')))
    props = {**props, 'project.version': v, 'project.groupId': g, 'version': v, **{e.tag: (e.text or '').strip() for e in (x.find('properties') if x.find('properties') is not None else [])}}
    fill = lambda t: re.sub(r'\$\{([^}]+)\}', lambda m: props.get(m[1], m[0]), (t or '').strip())
    managed = dict(managed)
    for d in x.findall('dependencyManagement/dependencies/dependency'):
        k = (fill(d.findtext('groupId')), fill(d.findtext('artifactId'))); managed[k] = fill(d.findtext('version'))
        if d.findtext('scope') == 'import': managed.update(pom(*k, managed[k])[3])
    deps = [(fill(d.findtext('groupId')), fill(d.findtext('artifactId')), fill(d.findtext('version'))) for d in x.findall('dependencies/dependency')
            if (d.findtext('scope') or 'compile') in ('compile', 'runtime') and d.findtext('optional') != 'true']
    return x.findtext('packaging') or 'jar', [(dg, da, dv or managed.get((dg, da), '')) for dg, da, dv in deps], props, managed

def save(c, folder, ext='jar'):
    name = f'{c[1]}-{c[2]}.{ext}'; to = os.path.join(OUT, folder, name)
    if os.path.exists(to): return name
    data = get(path(*c, ext)); want = (get(path(*c, ext + '.sha1')) or b'').decode().split()
    if data is None or not want or hashlib.sha1(data).hexdigest() != want[0]: raise SystemExit(f'Bad download: {name}')
    os.makedirs(os.path.dirname(to), exist_ok=True); open(to, 'wb').write(data)
    if ext == 'aar':
        import zipfile; open(to[:-4] + '.jar', 'wb').write(zipfile.ZipFile(to).read('classes.jar'))
    return name

seen, todo = {}, START
with ThreadPoolExecutor(8) as pool:
    while todo:
        for c in todo: seen.setdefault(c[:2], c[2])
        found = list(pool.map(lambda c: pom(*c), todo))
        jobs = [pool.submit(save, c, 'lib', 'aar' if f[0] == 'aar' else 'jar') for c, f in zip(todo, found) if f[0] in ('jar', 'aar', 'bundle')]
        for j in jobs: j.result()
        nxt = {}
        for f in found:
            for d in f[1]:
                if d[:2] not in seen and d[2] and '${' not in d[2]: nxt.setdefault(d[:2], d[2].strip('[]').split(',')[0])
        todo = [(*k, v) for k, v in nxt.items()]
    list(pool.map(lambda c: save(c, 'all'), ANDROID))
print(len(os.listdir(os.path.join(OUT, 'lib'))), 'libraries ready in', OUT)
