#!/usr/bin/env python3
"""Release steps for the Zmanim luach. Needs only Python 3; run it from anywhere.

  python3 tools/build.py stamp              give the app a new version if any of its files changed
  python3 tools/build.py check              look for mistakes that would break an update on phones
  python3 tools/build.py sky PATH           bring sky/ up to date from a copy of the tonights-sky repository, then stamp
  python3 tools/build.py claude-copy OUT    write the files for the "Zmanim luach" page in Claude into the folder OUT

CLAUDE.md explains when to use each one.
"""
import hashlib
import re
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
STAMPED = ['index.html', 'js/opinions.js', 'js/engine.js', 'js/defaults.js', 'js/app.js', 'sky/index.html', 'sw.js']
DATA = ['data/places-1.csv', 'data/places-2.csv', 'data/places-meta.json']
SKY_SCRIPTS = ['sky-data.js', 'astro.js', 'catalog.js', 'tour.js', 'guide.js', 'app.js']
KOSHER_CDN = 'https://cdn.jsdelivr.net/npm/kosher-zmanim@0.9.0/dist/kosher-zmanim.min.js'


def fail(message):
    sys.exit('build.py: ' + message)


def read(path):
    return path.read_bytes().decode('utf-8')


def write(path, text):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(text.encode('utf-8'))


def swap(text, old, new, where):
    """Replace text that must be there exactly once, so a changed file stops the build instead of passing unnoticed."""
    if text.count(old) != 1:
        fail(f'expected exactly one {old[:70]!r} in {where}, found {text.count(old)}')
    return text.replace(old, new)


def current_build():
    found = re.search(r"var BUILD = '([0-9a-f]{10})'", read(ROOT / 'sw.js'))
    return found.group(1) if found else fail('no BUILD line in sw.js')


def shell():
    """The files the offline copy holds, as listed in sw.js."""
    found = re.search(r'var SHELL = \[(.*?)\];', read(ROOT / 'sw.js'), re.S)
    return re.findall(r'"([^"]+)"', found.group(1)) if found else fail('no SHELL list in sw.js')


def content_build(build):
    """The version the files should carry: a hash of everything the app loads, leaving the version itself out."""
    total = hashlib.sha256()
    for name in sorted({p for p in shell() if p != './'} | set(STAMPED) | set(DATA)):
        content = (ROOT / name).read_bytes().replace(build.encode(), b'')
        total.update(f'{name}\0{len(content)}\0'.encode() + content)
    return total.hexdigest()[:10]


def stamp():
    old = current_build()
    new = content_build(old)
    if new == old:
        print(f'version {old}: nothing changed')
        return
    for name in STAMPED:
        text = read(ROOT / name)
        if old not in text:
            fail(f'{name} does not carry version {old}')
        write(ROOT / name, text.replace(old, new))
    print(f'version {old} -> {new}')


def check():
    build, problems, listed = current_build(), [], shell()
    for name in STAMPED:
        others = set(re.findall(r"\?v=([0-9a-f]{10})|ZL_BUILD = \"([0-9a-f]{10})\"|^\}\)\('([0-9a-f]{10})'\);", read(ROOT / name), re.M))
        others = {v for found in others for v in found if v} - {build}
        if build not in read(ROOT / name) or others:
            problems.append(f'{name} is not all on version {build}')
    for name in listed:
        if name != './' and not (ROOT / name).is_file():
            problems.append(f'sw.js lists {name}, which does not exist')
    for page, folder in (('index.html', ''), ('sky/index.html', 'sky/')):
        for source in re.findall(r'<script src="([^"]+)"', read(ROOT / page)):
            name = folder + source.split('?')[0]
            if name not in listed:
                problems.append(f'{page} loads {name}, which is missing from the offline list in sw.js')
    if problems:
        fail('\n  '.join(['problems found:'] + problems))
    if content_build(build) != build:
        print('note: the files differ from what this version was stamped with. Run "stamp" before releasing app changes.')
    print(f'version {build}: all files agree')


def sky(source):
    source = Path(source).resolve()
    build = current_build()
    page = read(source / 'index.html')
    for old, new in [
        ('<link rel="manifest" href="manifest.webmanifest">\n', ''),
        ('<link rel="icon" href="icon-192.png">', '<link rel="icon" href="../icons/icon-192.png">'),
        ('<link rel="apple-touch-icon" href="icon-192.png">', '<link rel="apple-touch-icon" href="../icons/icon-192.png">'),
        ('family=Atkinson+Hyperlegible:wght@400;700&family=Marcellus&', 'family=Assistant:wght@400;500;600;700&family=Frank+Ruhl+Libre:wght@400;500;700&'),
        ('Marcellus capitals name\n     the sky, Atkinson Hyperlegible carries everything that has to be read. Single theme by choice.',
         "Frank Ruhl Libre and Assistant, the\n     Zmanim luach's own faces, since this page is shown inside it. Single theme by choice."),
        ('--display:"Marcellus","Palatino Linotype",Palatino,Georgia,serif;', '--display:"Frank Ruhl Libre","Times New Roman",serif;'),
        ('--body:"Atkinson Hyperlegible","Segoe UI",Roboto,Helvetica,Arial,sans-serif;', '--body:"Assistant","Segoe UI",Roboto,Arial,sans-serif;'),
        ('<script src="places.js"></script>\n', ''),   # the place comes from the Zmanim app
    ] + [(f'<script src="{name}"></script>', f'<script src="{name}?v={build}"></script>') for name in SKY_SCRIPTS]:
        page = swap(page, old, new, 'tonights-sky/index.html')
    for name in SKY_SCRIPTS:
        shutil.copyfile(source / name, ROOT / 'sky' / name)
    write(ROOT / 'sky/index.html', page)
    stamp()


def claude_copy(out):
    """The page in Claude has no install or offline copy, takes the calculation library from a CDN, and carries no version."""
    out, build = Path(out).resolve(), current_build()
    if out == ROOT or ROOT in out.parents:
        fail('choose a folder outside the repository')
    if out.exists() and any(out.iterdir()):
        fail(f'{out} is not empty')

    page = read(ROOT / 'index.html').replace('?v=' + build, '')
    page, removed = re.subn(r'<(?:link rel="(?:manifest|icon|apple-touch-icon)"|meta name="(?:apple-mobile-web-app|mobile-web-app)-[^"]*") [^>]*>\n', '', page)
    if removed != 7:
        fail(f'expected 7 install lines in the head of index.html, found {removed}')
    page = swap(page, f'<script>window.ZL_BUILD = "{build}";</script>\n', '', 'index.html')
    page = swap(page, 'vendor/kosher-zmanim.min.js', KOSHER_CDN, 'index.html')
    page, removed = re.subn(r'<script>\n// Everything loaded as one version.*?</script>\n', '', page, flags=re.S)
    if removed != 1:
        fail('the closing script of index.html has changed')
    write(out / 'index.html', page)

    for name in ['opinions.js', 'engine.js', 'defaults.js', 'app.js']:
        text, removed = re.subn(r"\A/\* This file and the page that loaded it.*?\n\}\)\('" + build + r"'\);\n", '', read(ROOT / 'js' / name), flags=re.S)
        if removed != 1:
            fail(f'js/{name} does not start with the version check')
        write(out / 'js' / name, text)

    write(out / 'sky/index.html', read(ROOT / 'sky/index.html').replace('?v=' + build, ''))
    for name in ['sky/' + s for s in SKY_SCRIPTS] + DATA:
        (out / name).parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(ROOT / name, out / name)
    for path in sorted(p for p in out.rglob('*') if p.is_file()):
        if build in path.read_bytes().decode('utf-8'):
            fail(f'{path} still carries the version')
        print(path.relative_to(out).as_posix())


if __name__ == '__main__':
    args = sys.argv[1:]
    if args == ['stamp']:
        stamp()
    elif args == ['check']:
        check()
    elif len(args) == 2 and args[0] == 'sky':
        sky(args[1])
    elif len(args) == 2 and args[0] == 'claude-copy':
        claude_copy(args[1])
    else:
        sys.exit(__doc__)
