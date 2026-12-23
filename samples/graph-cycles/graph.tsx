const seed = 1
const left = ()=>seed
const right = ()=>seed
function join(){return left()+right()+recur()}
function recur(){return join()}
const Page=()=><span>{join()}</span>
const routes=<Route path="/join" element={<Page/>}/>
