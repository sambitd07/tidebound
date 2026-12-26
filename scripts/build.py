from pathlib import Path
import gzip
import json
import re
import shutil
import zipfile

root = Path(__file__).resolve().parents[1]
src = root / 'src'
dist = root / 'dist'
audio = src / 'tidebound-audio.zip'
with zipfile.ZipFile(audio) as bank:
    optional_tracks = [name for name in ('meadow', 'harbor', 'grove')
                       if f'{name}.mp3' in bank.namelist()]


def inline_game_assets(html):
    """Keep game modules in the authenticated Worker response, in page order."""
    included = set()

    def expand(match):
        name, extension = match.groups()
        if name in included:
            raise ValueError(f'Duplicate game asset: {name}')
        included.add(name)
        tag = 'script' if extension == 'js' else 'style'
        content = (src / name).read_text(encoding='utf-8')
        if not content.strip() or f'</{tag}' in content.lower():
            raise ValueError(f'Invalid inline {tag} in {name}')
        if name == 'tide-music.js':
            # The music controller picks a local fallback before making a request.
            content = f'window.TideTracks={json.dumps(optional_tracks)};\n{content}'
        return f'<{tag}>\n{content}\n</{tag}>'

    html = re.sub(r'<!--\s*include\s+(tide-[a-z0-9-]+[.](js|css))\s*-->', expand, html)
    if re.search(r'<!--\s*include\b', html):
        raise ValueError('Malformed include in tidebound.html')
    return html


pages = {
    '__GAME_HTML__': 'tidebound.html',
    '__GAME_LOGIN__': 'tidebound-login.html',
}
worker = (src / 'worker.template.js').read_text(encoding='utf-8')
for token, name in pages.items():
    page = (src / name).read_text(encoding='utf-8')
    if name == 'tidebound.html':
        page = inline_game_assets(page)
    worker = worker.replace(token, json.dumps(page))

dist.mkdir(exist_ok=True)
shutil.copyfile(src / '_routes.json', dist / '_routes.json')
(dist / '_worker.js').write_text(worker, encoding='utf-8')

target = dist / 'catan' / 'audio'
target.mkdir(parents=True, exist_ok=True)
with zipfile.ZipFile(audio) as bank:
    for entry in bank.infolist():
        if not re.fullmatch(r'[a-z0-9_]+[.]mp3', entry.filename):
            raise ValueError('Unexpected audio filename')
        (target / entry.filename).write_bytes(bank.read(entry))
# Keep the local build footprint visible without contacting Cloudflare.
files = [path for path in dist.rglob('*') if path.is_file()]
largest = max(files, key=lambda path: path.stat().st_size)
bundle = (dist / '_worker.js').read_bytes()
print(f'Worker: {len(bundle):,} bytes, {len(gzip.compress(bundle, mtime=0)):,} bytes gzip.')
print(f'Deployment: {len(files)} files, {sum(path.stat().st_size for path in files):,} bytes. '
      f'Largest file: {largest.relative_to(dist).as_posix()} ({largest.stat().st_size:,} bytes).')
