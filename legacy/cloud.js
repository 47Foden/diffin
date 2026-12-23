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
  if(data.action==='prepare')return post(data)
  const books=await get('diffin-v1')||[]
  let book=data.fresh?undefined:books.find(b=>b.id===data.id)||books[0]
  if(data.action==='lecture'){
    if(!book?.lecture)throw Error('이 세션에는 강의 자료가 없습니다.')
    if(book.pages===undefined){
      book.pages=(await post({action:'prepare',lecture:book.lecture})).pages
      await set('diffin-v1',books)
    }
    return {lecture:book.lecture,pages:book.pages||[]}
  }
  if(data.action==='create'){
    const labels=[data.course,data.chapter,data.topic].map(s=>s.trim())
    if(books.some(b=>b.labels.every((x,i)=>x===labels[i])))
      throw Error('같은 세션이 있습니다. 목록에서 선택하세요.')
    book={id:Date.now(),labels,lecture:data.lecture||'',pages:data.pages||[],turns:[]}
    books.unshift(book)
  }
  if(data.action==='ask'||data.action==='explore'){
    const history=book.turns.slice(-6).map(([q,r])=>[q,{focus:r.focus,card:r.card,answer:r.answer.slice(0,1500)}])
    const cards=data.card?book.turns.flatMap(([,r])=>[...(r.cards||[]),...(r.reading_cards||[])]).filter(c=>c.id===data.card).slice(-1):undefined
    const turn=await post({...data,history,cards,labels:book.labels,lecture:book.lecture})
    const result=turn[1]
    result.related=books.filter(b=>b!==book && b.turns.some(([,r])=>
      r.path.some(k=>result.path.slice(2).includes(k))))
      .slice(0,5).map(b=>[b.id,b.labels[0],b.labels[2]])
    const prior=data.refresh&&data.action==='explore'
      ?book.turns.findLastIndex(([,r])=>Array.isArray(r.cards)):-1
    if(prior<0)book.turns.push(turn)
    else{
      const previous=book.turns[prior][1]
      if(!result.reading_cards.length&&result.cards.every(c=>c.search_source==='문헌 정리')
          &&(previous.cards.length||previous.reading_cards?.length)&&previous.page===result.page){
        result.cards=previous.cards
        result.reading_cards=previous.reading_cards||[]
        if(result.cards.length||result.reading_cards.length)result.status+=' 이전 검색 결과를 표시합니다.'
      }
      book.turns[prior]=turn
    }
  }
  if(data.action)await set('diffin-v1',books)
  return {sessions:books.map(b=>[b.id,...b.labels]),id:book?.id,lectures:books.filter(b=>b.lecture).map(b=>b.id),turns:book?.turns||[]}
}
