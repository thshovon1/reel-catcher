// where things are: the extension (repo/extension), the test clips (made by make-fixtures.sh), a scratch folder
const path = require('path'), os = require('os'), fs = require('fs');
const EXT = path.resolve(__dirname, '..', '..', '..', 'extension');
const FX = path.join(__dirname, 'fixtures');
const TMP = fs.mkdtempSync(path.join(os.tmpdir(), 'rc-e2e-'));
process.on('exit', () => { try { fs.rmSync(TMP, { recursive: true, force: true }); } catch (_) {} });
module.exports = { EXT, FX, TMP };
