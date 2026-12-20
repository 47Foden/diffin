import {get,set} from './storage.js'

export async function readPDF(file){
  const pdf=await import('./pdf.mjs')
  pdf.GlobalWorkerOptions.workerSrc='/pdf.worker.mjs'
  const task=pdf.getDocument({data:await file.arrayBuffer(),cMapUrl:'/cmaps/',cMapPacked:true})
  try{
    const doc=await task.promise, pages=[]
    for(let i=1;i<=doc.numPages;i++){
      const page=await doc.getPage(i)
      const content=await page.getTextContent()
      pages.push(content.items.map(x=>x.str+(x.hasEOL?'\n':' ')).join(''))
      page.cleanup()
    }
    return pages.join('\f')
  }finally{await task.destroy()}
}

export async function notebook(data,post){
  if(data.action==='analyze')return post(data)
  const books=await get('diffin-v1')||[]
  let book=books.find(b=>b.id===data.id)||books[0]
  if(data.action==='create'){
    const labels=[data.course,data.chapter,data.topic].map(s=>s.trim())
    if(books.some(b=>b.labels.every((x,i)=>x===labels[i])))
      throw Error('같은 세션이 있습니다. 목록에서 선택하세요.')
    book={id:Date.now(),labels,lecture:data.lecture,turns:[]}
    books.unshift(book)
  }
  if(data.action==='ask'){
    const history=book.turns.slice(-6).map(([q,r])=>[q,{focus:r.focus,answer:r.answer.slice(0,1500)}])
    const turn=await post({...data,history,labels:book.labels,lecture:book.lecture})
    const result=turn[1]
    result.related=books.filter(b=>b!==book && b.turns.some(([,r])=>
      r.path.some(k=>result.path.slice(2).includes(k))))
      .slice(0,5).map(b=>[b.id,b.labels[0],b.labels[2]])
    book.turns.push(turn)
  }
  if(data.action)await set('diffin-v1',books)
  return {sessions:books.map(b=>[b.id,...b.labels]),id:book?.id,turns:book?.turns||[]}
}
