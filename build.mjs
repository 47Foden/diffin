import {mkdirSync,copyFileSync,readFileSync,writeFileSync,cpSync} from 'node:fs'
mkdirSync('dist',{recursive:true})
writeFileSync('dist/index.html',readFileSync('index.html','utf8').replace('const cloud=false','const cloud=true'))
for(const file of ['pdf.mjs','pdf.worker.mjs'])
  copyFileSync('node_modules/pdfjs-dist/build/'+file,'dist/'+file)
cpSync('node_modules/pdfjs-dist/cmaps','dist/cmaps',{recursive:true})
copyFileSync('node_modules/idb-keyval/dist/index.js','dist/storage.js')
copyFileSync('cloud.js','dist/cloud.js')
