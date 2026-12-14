// Digitaal Vlaanderen returns "Street, City (postcode)" or "Street 1, postcode City".
export function suggestion(label){
 const [street, locality='']=label.split(/,\s*/);
 const full=/^\d{4}\s+/.test(locality);
 const postcode=locality.match(/\((\d{4})\)$/)?.[1];
 return {street,locality,postcode,full,label};
}

export function searchText(value,street){
 const text=value.trim();
 if(!text || text.includes(',') || /\d\s+\p{L}{2,}/u.test(text) || /^\d{4}\s/.test(text))return text;
 const code=street?.postcode && text.startsWith(street.street+' ')?street.postcode+' ':'';
 return text+', '+code+'Antwerpen';
}

const base='https://geo.api.vlaanderen.be/geolocation/v4/';
export async function geocode(method,params,signal){
 const res=await fetch(base+method+'?'+new URLSearchParams(params),{
  signal:AbortSignal.any([signal,AbortSignal.timeout(9000)])
 });
 if(!res.ok)throw Error('Address service unavailable');
 return res.json();
}

// A single combobox handles both live suggestions and multiple exact matches.
export function addressSearch({form,input,list,note,signal,t,reset,lookup,choose}){
 let street=null,timer,pending,highlight=-1;
 function dismiss(){
  clearTimeout(timer);
  timer=null;
  pending?.abort();
  list.replaceChildren();
  list.hidden=true;
  input.setAttribute('aria-expanded','false');
  input.removeAttribute('aria-activedescendant');
  input.removeAttribute('aria-busy');
  highlight=-1;
  note.textContent='';
 }
 signal.addEventListener('abort',dismiss,{once:true});
 function select(item){
  dismiss();
  if(item.point){choose(item);return}
  if(item.full){
   input.value=item.label;
   input.blur();
   lookup();
   return;
  }
  street=item;
  input.value=item.street+' ';
  input.focus();
  input.setSelectionRange(input.value.length,input.value.length);
  note.textContent=t.houseNumber+' · '+item.locality;
 }
 function present(results){
  dismiss();
  results.forEach((item,i)=>{
   const row=document.createElement('button');
   row.type='button';
   row.id='address-'+i;
   row.setAttribute('role','option');
   row.setAttribute('aria-selected','false');
   row.tabIndex=-1;
   const title=document.createElement('b'), city=document.createElement('span');
   title.textContent=item.street;
   city.textContent=item.locality;
   row.append(title,city);
   row.onmousedown=e=>e.preventDefault();
   row.onclick=()=>select(item);
   list.append(row);
  });
  list.hidden=false;
  list.scrollTop=0;
  input.setAttribute('aria-expanded','true');
 }
 function text(){return searchText(input.value,street)}
 async function suggest(){
  const controller=new AbortController();
  pending=controller;
  input.setAttribute('aria-busy','true');
  try{
   const data=await geocode('Suggestion',{q:text(),c:10},controller.signal);
   if(controller.signal.aborted)return;
   const results=[...new Set(data.SuggestionResult)].filter(Boolean).map(suggestion);
   if(results.length)present(results);
   else note.textContent=t.noMatches;
  }catch{
   if(!controller.signal.aborted)note.textContent=t.error;
  }finally{
   if(pending===controller)input.removeAttribute('aria-busy');
  }
 }
 input.oninput=e=>{
  reset();
  if(street&&!input.value.startsWith(street.street+' '))street=null;
  if(input.value.trim()&&!e.isComposing)timer=setTimeout(suggest,180);
 };
 input.onkeydown=e=>{
  if(e.isComposing)return;
  if(e.key==='Escape'&&(timer||!list.hidden||input.hasAttribute('aria-busy')||note.textContent)){
   e.preventDefault();dismiss();return;
  }
  const rows=list.children;
  if(!rows.length)return;
  if(e.key==='Enter'&&highlight>=0){
   e.preventDefault();rows[highlight].click();return;
  }
  if(!['ArrowDown','ArrowUp'].includes(e.key))return;
  e.preventDefault();
  if(highlight>=0)rows[highlight].setAttribute('aria-selected','false');
  highlight=e.key==='ArrowDown'?(highlight+1)%rows.length:highlight<=0?rows.length-1:highlight-1;
  const row=rows[highlight];
  row.setAttribute('aria-selected','true');
  input.setAttribute('aria-activedescendant',row.id);
  row.scrollIntoView({block:'nearest'});
 };
 form.onsubmit=e=>{
  e.preventDefault();
  if(street&&input.value.trim()===street.street){
   input.focus();note.textContent=t.houseNumber+' · '+street.locality;return;
  }
  lookup();
 };
 function outside(e){if(!form.contains(e.target))dismiss()}
 document.addEventListener('pointerdown',outside,{signal});
 document.addEventListener('focusin',outside,{signal});
 return {dismiss,text,present};
}
