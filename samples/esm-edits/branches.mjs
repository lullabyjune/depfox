// The two public pages use distinct names. /bypass always imports the implementation directly.
const impl = "export function Button(){}\nexport function Badge(){}"
const router = "import {Route} from 'react-router-dom'\n"
const route = (name,url)=>"<Route path='/"+url+"' element={<"+name+"/>}/>"
function screens(file,first,second,label) {
  const component=label[0].toUpperCase()+label.slice(1)+'Page'
  const firstPage=component+'A'
  const secondPage=component+'B'
  return [
    "import {"+first+" as A, "+second+" as B} from './"+file+".js'",
    "const "+firstPage+"=()=> <A/>",
    "const "+secondPage+"=()=> <B/>",
    "export const "+label+"Routes=()=> <>"+route(firstPage,label+'-a')+route(secondPage,label+'-b')+"</>"
  ].join('\n')
}

export function project(mode,format){
  const compact=format==='inline'
  const star=mode==='star'
  const named=mode==='named'
  const head=named || star?'export':'import'
  const names=compact ? '{Button as First, Badge as Second}' : '{\n Button as First,\n Badge as Second\n}'
  const fields=star?'*':names
  const separator=star && !compact?'\n':' '
  const statement=head+' '+fields+separator+"from './lib.js'"
  const lines=[statement]
  const files={
    'lib.js':impl,
    'bypass.tsx':router+"import {Button} from './lib.js'\nconst Direct=()=> <Button/>\nexport const Side=()=>"+route('Direct','bypass')
  }
  if(mode==='forward'||mode==='both')lines.push('export {First,Second}')
  if(mode==='local'||mode==='both') {
    lines.push('export const LocalA=()=> <First/>','export const LocalB=()=> <Second/>')
    files['local.tsx']=router+screens('bridge','LocalA','LocalB','local')
  }
  if(!['local','unused'].includes(mode)){
    files['public.tsx']=router+screens('bridge',star?'Button':'First',star?'Badge':'Second','public')
  }
  files['bridge.js']=lines.join('\n')
  return files
}
