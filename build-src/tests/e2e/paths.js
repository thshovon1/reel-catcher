// where things are: the extension, the test clips (made by make-fixtures.sh), a scratch folder
const path = require('path'), os = require('os'), fs = require('fs');
const SRC = path.resolve(__dirname, '..', '..', '..', 'extension');
const FX = path.join(__dirname, 'fixtures');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-e2e-'));
// The controls Reel Catcher draws over a page sit in a closed shadow root, which a test can't look into either.
// The suites load a copy of the extension with that one flag changed.
const EXT = path.join(TMP, 'extension'), content = path.join(EXT, 'content.js');
fs.cpSync(SRC, EXT, { recursive: true });
const code = fs.readFileSync(content, 'utf8'), open = code.replace("attachShadow({ mode: 'closed' })", "attachShadow({ mode: 'open' })");
if (open === code) throw new Error('content.js: the closed shadow root was not found');
fs.writeFileSync(content, open);
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {} });
module.exports = { EXT, FX, TMP };
