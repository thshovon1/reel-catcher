const fs = require('node:fs'), vm = require('node:vm'), assert = require('node:assert/strict');
vm.runInThisContext(fs.readFileSync('filenames.js','utf8'));
const video = {mime:'video/mp4',name:'Forest.mp4',site:'Example',h:720};
const used = new Set();
assert.equal(clipFilename(video,null,'{site} - {title}.{ext}',used),'Example - Forest.mp4');
assert.equal(clipFilename(video,null,'{site} - {title}',used),'Example - Forest (2).mp4');
assert.equal(clipFilename({...video,name:'CON'}),'_CON.mp4');
assert.equal(clipFilename(video,{type:'image/png'},'{quality}'),'720p.png');
assert.equal(clipFilename({...video,name:'../a\\b:c'}),'a b c.mp4');
(async () => {
  const read = async () => new Blob(['sample'],{type:'video/mp4'});
  const result = await clipFiles([video,video],null,null,new Set(),read);
  assert.equal(result[1].name,'Forest (2).mp4');
  await assert.rejects(clipFiles([video],null,AbortSignal.abort(),new Set(),read),{name:'AbortError'});
  console.log('PASS export templates, reserved names, duplicates, MIME extension, cancellation');
})();
