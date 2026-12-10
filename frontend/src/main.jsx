import React, { useEffect, useMemo, useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { BrowserMultiFormatReader } from '@zxing/browser'
import {
  LayoutDashboard, Package, ArrowDownToLine, ArrowUpFromLine, ScanBarcode,
  ClipboardList, CalendarClock, Users, Settings, Search, Bell, Menu, X,
  Plus, Camera, LogOut, TrendingUp, AlertTriangle, Boxes, CircleDollarSign,
  ChevronRight, RefreshCw, CheckCircle2, LoaderCircle, Leaf, ShieldCheck
} from 'lucide-react'
import './style.css'

const API = import.meta.env.VITE_API_URL || 'http://127.0.0.1:8000'
const money = v => new Intl.NumberFormat('pt-BR',{style:'currency',currency:'BRL'}).format(Number(v||0))
const qty = v => new Intl.NumberFormat('pt-BR',{maximumFractionDigits:3}).format(Number(v||0))

function App(){
  const [token,setToken] = useState(localStorage.getItem('cs_token')||'')
  const [company,setCompany] = useState(localStorage.getItem('cs_company')||'')
  const [employee,setEmployee] = useState(localStorage.getItem('cs_employee')||'')
  const [role,setRole] = useState(localStorage.getItem('cs_role')||'')
  const [page,setPage] = useState('dashboard')
  const [mobileMenu,setMobileMenu] = useState(false)
  const [toast,setToast] = useState('')
  const [busy,setBusy] = useState(false)
  const [dashboard,setDashboard] = useState(null)
  const [products,setProducts] = useState([])
  const [movements,setMovements] = useState([])
  const [expiring,setExpiring] = useState([])
  const [departments,setDepartments] = useState([])
  const [consumption,setConsumption] = useState({period:'day',departments:[]})
  const [search,setSearch] = useState('')
  const [modal,setModal] = useState('')
  const [form,setForm] = useState({})
  const [cameraOpen,setCameraOpen] = useState(false)
  const [cameraError,setCameraError] = useState('')
  const videoRef = useRef(null)
  const controlsRef = useRef(null)

  const headers = useMemo(()=>({'Content-Type':'application/json', ...(token?{Authorization:`Bearer ${token}`}:{})}),[token])
  const notify = msg => {setToast(msg); setTimeout(()=>setToast(''),3200)}
  async function api(path, options={}){
    const res = await fetch(`${API}${path}`,{...options,headers:{...headers,...options.headers}})
    const data = await res.json().catch(()=>({detail:'Falha na comunicação com o servidor.'}))
    if(!res.ok) throw new Error(data.detail || 'Não foi possível concluir.')
    return data
  }
  async function login(e){
    e.preventDefault(); setBusy(true)
    try{
      const data=await api('/auth/login',{method:'POST',body:JSON.stringify({establishment_name:company,password:form.password})})
      setToken(data.access_token); setEmployee(data.employee_name); setRole(data.role)
      localStorage.setItem('cs_token',data.access_token); localStorage.setItem('cs_company',company)
      localStorage.setItem('cs_employee',data.employee_name); localStorage.setItem('cs_role',data.role)
      setForm({}); notify('Bem-vindo ao ControlStock!')
    }catch(err){notify(err.message)}finally{setBusy(false)}
  }
  function logout(){
    localStorage.removeItem('cs_token');localStorage.removeItem('cs_employee');localStorage.removeItem('cs_role')
    setToken('');setEmployee('');setRole('');setPage('dashboard')
  }
  async function loadAll(){
    if(!token)return
    try{
      const [d,p,m,x,deps]=await Promise.all([
        api('/dashboard'),api('/products'),api('/movements?limit=8'),api('/stock/expiring?days=30'),api('/departments')
      ])
      setDashboard(d);setProducts(p);setMovements(m);setExpiring(x);setDepartments(deps)
    }catch(err){notify(err.message)}
  }
  useEffect(()=>{loadAll()},[token])
  useEffect(()=>{if(!cameraOpen)return; let active=true
    const reader=new BrowserMultiFormatReader()
    reader.decodeFromVideoDevice(undefined,videoRef.current,(result,err,controls)=>{
      controlsRef.current=controls
      if(result && active){
        const code=result.getText()
        setForm(f=>({...f,barcode:code}))
        setCameraOpen(false); controls.stop(); notify(`Código lido: ${code}`)
      }
    }).catch(e=>{if(active)setCameraError('Não foi possível abrir a câmera. Verifique a permissão do navegador.')})
    return ()=>{active=false;controlsRef.current?.stop()}
  },[cameraOpen])

  const nav=[
    ['dashboard','Visão geral',LayoutDashboard],
    ['products','Produtos',Package],
    ['receive','Entrada de mercadoria',ArrowDownToLine],
    ['withdraw','Saída de mercadoria',ArrowUpFromLine],
    ['stock','Estoque atual',Boxes],
    ['expiring','Validade',CalendarClock],
    ['history','Histórico',ClipboardList],
    ['departments','Departamentos',Users],
    ...(role==='admin'?[['employees','Funcionários',Users]]:[])
  ]
  const title=nav.find(n=>n[0]===page)?.[1]||'Visão geral'
  function go(p){setPage(p);setMobileMenu(false);setModal('');}
  function openForm(type){setForm({barcode:'',name:'',category:'',unit:'un',sale_price:'',min_stock:'',quantity:'',lot_code:'',expiry_date:'',note:'',unit_cost:'',department_id:departments[0]?.id||''});setModal(type)}
  async function submitProduct(e){
    e.preventDefault();setBusy(true)
    try{await api('/products',{method:'POST',body:JSON.stringify({...form,sale_price:Number(form.sale_price||0),min_stock:Number(form.min_stock||0)})});notify('Produto cadastrado!');setModal('');await loadAll()}
    catch(err){notify(err.message)}finally{setBusy(false)}
  }
  async function submitMovement(e){
    e.preventDefault();setBusy(true)
    const endpoint=modal==='receive'?'/stock/receive':'/stock/withdraw'
    const body={barcode:form.barcode,quantity:Number(form.quantity),note:form.note||null}
    if(modal==='withdraw') body.department_id=Number(form.department_id)
    if(modal==='receive'){body.lot_code=form.lot_code||null;body.expiry_date=form.expiry_date||null;body.unit_cost=Number(form.unit_cost||0)}
    try{const data=await api(endpoint,{method:'POST',body:JSON.stringify(body)});notify(data.message);setModal('');await loadAll()}
    catch(err){notify(err.message)}finally{setBusy(false)}
  }
  async function createDepartment(e){
    e.preventDefault();setBusy(true)
    try{await api('/departments',{method:'POST',body:JSON.stringify({name:form.department_name})});notify('Departamento criado!');setModal('');await loadAll()}
    catch(err){notify(err.message)}finally{setBusy(false)}
  }
  async function loadConsumption(period='day'){
    try{setConsumption(await api(`/department-consumption?period=${period}`))}
    catch(err){notify(err.message)}
  }
  async function searchProducts(e){e?.preventDefault();try{setProducts(await api(`/products?search=${encodeURIComponent(search)}`))}catch(err){notify(err.message)}}
  const filteredProducts=products.filter(p=>`${p.name} ${p.barcode}`.toLowerCase().includes(search.toLowerCase()))

  if(!token)return <div className="login-wrap"><div className="login-card">
    <div className="brand-mark"><Leaf size={26}/></div><div className="brand-name">Control<span>Stock</span></div>
    <p className="muted center">Seu estoque sob controle.</p>
    <form onSubmit={login} className="login-form">
      <label>Nome do estabelecimento<input value={company} onChange={e=>setCompany(e.target.value)} placeholder="Ex.: Minha Loja" required/></label>
      <label>Senha<input type="password" value={form.password||''} onChange={e=>setForm({...form,password:e.target.value})} placeholder="Digite sua senha" required/></label>
      <button className="primary full" disabled={busy}>{busy?<LoaderCircle className="spin"/>:'Entrar'}</button>
    </form><div className="login-foot"><ShieldCheck size={15}/> Acesso protegido por senha individual</div>
  </div>{toast&&<div className="toast">{toast}</div>}</div>

  return <div className="app-shell">
    {mobileMenu&&<div className="scrim" onClick={()=>setMobileMenu(false)}/>}
    <aside className={`sidebar ${mobileMenu?'show':''}`}>
      <div className="side-brand"><div className="brand-mark small"><Leaf size={19}/></div><div>Control<span>Stock</span></div><button className="mobile-close" onClick={()=>setMobileMenu(false)}><X/></button></div>
      <div className="store-chip"><span className="store-dot"/><div><b>{company}</b><small>{role==='admin'?'Administrador':'Funcionário'}</small></div></div>
      <div className="nav-label">MENU PRINCIPAL</div>
      <nav>{nav.map(([id,label,Icon])=><button key={id} className={`nav-item ${page===id?'active':''}`} onClick={()=>go(id)}><Icon size={18}/><span>{label}</span>{page===id&&<ChevronRight size={15} className="nav-arrow"/>}</button>)}</nav>
      <div className="sidebar-bottom"><div className="help-card"><div className="help-icon"><ShieldCheck size={18}/></div><b>Estoque organizado</b><p>Entradas, saídas e validade em um só lugar.</p></div><button className="nav-item logout" onClick={logout}><LogOut size={18}/> Sair do sistema</button></div>
    </aside>
    <main className="main">
      <header className="topbar"><button className="menu-toggle" onClick={()=>setMobileMenu(true)}><Menu/></button><div className="crumb">ControlStock <span>/</span> <b>{title}</b></div><div className="top-actions"><button className="icon-btn" onClick={loadAll} title="Atualizar"><RefreshCw size={18}/></button><div className="user-avatar">{employee.slice(0,1).toUpperCase()}</div><div className="user-info"><b>{employee}</b><small>{role==='admin'?'Administrador':'Funcionário'}</small></div></div></header>
      <div className="content">
        <div className="page-heading"><div><div className="eyebrow">PAINEL DE CONTROLE</div><h1>{title}</h1><p>{page==='dashboard'?'Acompanhe o movimento da sua loja em tempo real.':'Gerencie as informações do seu estoque.'}</p></div>
          {page==='products'&&<button className="primary" onClick={()=>openForm('product')}><Plus size={17}/> Novo produto</button>}
          {page==='receive'&&<button className="primary" onClick={()=>openForm('receive')}><Plus size={17}/> Registrar entrada</button>}
          {page==='withdraw'&&<button className="primary" onClick={()=>openForm('withdraw')}><ScanBarcode size={17}/> Registrar saída</button>}
        </div>

        {page==='dashboard'&&<><div className="stat-grid">
          <Stat icon={Package} label="Produtos cadastrados" value={dashboard?.products??'—'} tone="green"/>
          <Stat icon={Boxes} label="Unidades em estoque" value={qty(dashboard?.units_in_stock)} tone="blue"/>
          <Stat icon={AlertTriangle} label="Abaixo do mínimo" value={dashboard?.low_stock_products??'—'} tone="orange"/>
          <Stat icon={CalendarClock} label="Lotes vencendo em 30 dias" value={dashboard?.lots_expiring_in_30_days??'—'} tone="purple"/>
        </div><div className="dashboard-grid"><section className="panel"><div className="panel-head"><div><h3>Movimentações recentes</h3><p>Últimas operações registradas</p></div><button className="text-btn" onClick={()=>go('history')}>Ver histórico <ChevronRight size={15}/></button></div><MovementTable rows={movements.slice(0,6)}/></section>
          <section className="panel"><div className="panel-head"><div><h3>Atenção à validade</h3><p>Produtos vencidos ou próximos do vencimento</p></div><CalendarClock size={19} className="muted-icon"/></div>{expiring.length?expiring.slice(0,5).map((x,i)=><div className="expiry-row" key={i}><div className="expiry-symbol"><AlertTriangle size={17}/></div><div className="expiry-info"><b>{x.product}</b><small>Lote {x.lot||'sem identificação'} · {qty(x.quantity)} un.</small></div><span className="expiry-date">{new Date(x.expiry_date+'T12:00:00').toLocaleDateString('pt-BR')}</span></div>):<Empty text="Nenhum lote vencendo nos próximos 30 dias."/>}</section></div>
          <div className="quick-grid"><Quick icon={ArrowDownToLine} title="Entrada de mercadoria" desc="Registrar compra e validade" onClick={()=>openForm('receive')}/><Quick icon={ScanBarcode} title="Saída por código de barras" desc="Dar baixa rapidamente" onClick={()=>openForm('withdraw')}/><Quick icon={Package} title="Cadastrar produto" desc="Adicionar item ao catálogo" onClick={()=>openForm('product')}/></div>
        </>}
        {page==='products'&&<section className="panel"><div className="toolbar"><div className="searchbox"><Search size={17}/><input placeholder="Buscar por nome ou código de barras..." value={search} onChange={e=>setSearch(e.target.value)}/></div><span className="result-count">{filteredProducts.length} produtos</span></div><ProductTable rows={filteredProducts}/></section>}
        {page==='stock'&&<section className="panel"><div className="panel-head"><div><h3>Posição atual do estoque</h3><p>Saldo consolidado por produto</p></div><button className="icon-btn" onClick={async()=>{try{setProducts(await api('/products'))}catch(e){notify(e.message)}}}><RefreshCw size={17}/></button></div><StockTable api={api}/></section>}
        {page==='receive'&&<ActionLanding icon={ArrowDownToLine} title="Entrada de mercadoria" desc="Registre a chegada de produtos, informe lote e validade para manter o controle organizado." action="Registrar entrada" onClick={()=>openForm('receive')}/>}
        {page==='withdraw'&&<ActionLanding icon={ScanBarcode} title="Saída de mercadoria" desc="Informe ou leia o código de barras. O sistema baixa primeiro os lotes com vencimento mais próximo." action="Registrar saída" onClick={()=>openForm('withdraw')}/>}
        {page==='expiring'&&<section className="panel"><div className="panel-head"><div><h3>Controle de validade</h3><p>Lotes com vencimento em até 30 dias, incluindo vencidos</p></div></div><ExpiryTable rows={expiring}/></section>}
        {page==='history'&&<section className="panel"><div className="panel-head"><div><h3>Histórico de movimentações</h3><p>Registro das operações realizadas pelos usuários</p></div></div><MovementTable rows={movements}/></section>}
        {page==='departments'&&<section className="panel"><div className="panel-head"><div><h3>Consumo por departamento</h3><p>Veja o que cada setor retirou do estoque.</p></div>{role==='admin'&&<button className="primary" onClick={()=>{setForm({department_name:''});setModal('department')}}><Plus size={16}/> Criar departamento</button>}</div><DepartmentReport api={api} notify={notify} departments={departments} onRefresh={loadAll}/></section>}
        {page==='employees'&&<Employees api={api} notify={notify} role={role}/> }
      </div>
      <footer className="footer">ControlStock <span>•</span> Controle simples, estoque em dia.</footer>
    </main>
    {modal&&<div className="modal-backdrop" onClick={()=>setModal('')}><div className="modal" onClick={e=>e.stopPropagation()}>
      <div className="modal-head"><div><div className="eyebrow">CONTROLO DE ESTOQUE</div><h2>{modal==='product'?'Cadastrar produto':modal==='receive'?'Registrar entrada':modal==='department'?'Criar departamento':'Registrar saída'}</h2></div><button className="icon-btn" onClick={()=>setModal('')}><X/></button></div>
      <form onSubmit={modal==='product'?submitProduct:modal==='department'?createDepartment:submitMovement} className="modal-form">
        {modal==='department'?<><label>Nome do departamento<input required minLength="2" value={form.department_name||''} onChange={e=>setForm({...form,department_name:e.target.value})} placeholder="Ex.: Cozinha, Padaria, Churrasco"/></label><p className="muted">Depois de criado, o departamento ficará disponível na hora de registrar uma saída.</p></>:modal==='product'?<><label>Nome do produto<input required value={form.name||''} onChange={e=>setForm({...form,name:e.target.value})} placeholder="Ex.: Arroz tipo 1"/></label><label>Código de barras<div className="scan-field"><input required value={form.barcode||''} onChange={e=>setForm({...form,barcode:e.target.value})} placeholder="Bipe com leitor USB"/><button type="button" className="scan-btn" onClick={()=>{setCameraError('');setCameraOpen(true)}}><Camera size={17}/> Câmera</button></div></label><div className="form-row"><label>Categoria<input value={form.category||''} onChange={e=>setForm({...form,category:e.target.value})} placeholder="Mercearia"/></label><label>Unidade<select value={form.unit||'un'} onChange={e=>setForm({...form,unit:e.target.value})}><option value="un">Unidade</option><option value="kg">Kg</option><option value="g">Grama</option><option value="l">Litro</option><option value="cx">Caixa</option><option value="pct">Pacote</option></select></label></div><div className="form-row"><label>Preço de venda (R$)<input type="number" min="0" step="0.01" value={form.sale_price||''} onChange={e=>setForm({...form,sale_price:e.target.value})}/></label><label>Estoque mínimo<input type="number" min="0" step="0.001" value={form.min_stock||''} onChange={e=>setForm({...form,min_stock:e.target.value})}/></label></div></>:<><label>Código de barras<div className="scan-field"><input required autoFocus value={form.barcode||''} onChange={e=>setForm({...form,barcode:e.target.value})} placeholder="Bipe com leitor USB"/><button type="button" className="scan-btn" onClick={()=>{setCameraError('');setCameraOpen(true)}}><Camera size={17}/> Câmera</button></div></label><label>Quantidade<input required type="number" min="0.001" step="0.001" value={form.quantity||''} onChange={e=>setForm({...form,quantity:e.target.value})} placeholder="0"/></label>{modal==='withdraw'&&<label>Departamento que está retirando<select required value={form.department_id||''} onChange={e=>setForm({...form,department_id:e.target.value})}><option value="">Selecione o departamento</option>{departments.map(d=><option key={d.id} value={d.id}>{d.name}</option>)}</select></label>}{modal==='receive'&&<><label>Custo unitário da compra (R$)<input required type="number" min="0" step="0.0001" value={form.unit_cost||''} onChange={e=>setForm({...form,unit_cost:e.target.value})} placeholder="Ex.: 5,50"/></label><div className="form-row"><label>Número do lote<input value={form.lot_code||''} onChange={e=>setForm({...form,lot_code:e.target.value})} placeholder="Opcional"/></label><label>Data de validade<input type="date" value={form.expiry_date||''} onChange={e=>setForm({...form,expiry_date:e.target.value})}/></label></div></>}<label>Observação (opcional)<input value={form.note||''} onChange={e=>setForm({...form,note:e.target.value})} placeholder="Ex.: compra do fornecedor"/></label></>}
        <div className="modal-actions"><button type="button" className="secondary" onClick={()=>setModal('')}>Cancelar</button><button className="primary" disabled={busy}>{busy?<LoaderCircle className="spin"/>:<CheckCircle2 size={17}/>} Confirmar</button></div>
      </form>
    </div></div>}
    {cameraOpen&&<div className="modal-backdrop" onClick={()=>setCameraOpen(false)}><div className="modal camera-modal" onClick={e=>e.stopPropagation()}><div className="modal-head"><h2>Ler código de barras</h2><button className="icon-btn" onClick={()=>setCameraOpen(false)}><X/></button></div><video ref={videoRef} className="camera-video"/><p className="muted">Aponte a câmera para o código de barras do produto.</p>{cameraError&&<p className="error-text">{cameraError}</p>}</div></div>}
    {toast&&<div className="toast">{toast}</div>}
  </div>
}

function Stat({icon:Icon,label,value,tone}){return <div className="stat-card"><div className={`stat-icon ${tone}`}><Icon size={20}/></div><div><div className="stat-value">{value}</div><div className="stat-label">{label}</div></div></div>}
function Quick({icon:Icon,title,desc,onClick}){return <button className="quick-card" onClick={onClick}><div className="quick-icon"><Icon size={20}/></div><div><b>{title}</b><small>{desc}</small></div><ChevronRight size={18} className="quick-arrow"/></button>}
function Empty({text}){return <div className="empty"><Package size={25}/><span>{text}</span></div>}
function ProductTable({rows}){return <div className="table-wrap"><table><thead><tr><th>Produto</th><th>Código de barras</th><th>Categoria</th><th>Preço</th><th>Unidade</th></tr></thead><tbody>{rows.length?rows.map(p=><tr key={p.id}><td><b>{p.name}</b></td><td className="mono">{p.barcode}</td><td>{p.category||'—'}</td><td>{money(p.sale_price)}</td><td>{p.unit}</td></tr>):<tr><td colSpan="5"><Empty text="Nenhum produto encontrado."/></td></tr>}</tbody></table></div>}
function MovementTable({rows}){return <div className="table-wrap"><table><thead><tr><th>Operação</th><th>Produto</th><th>Quantidade</th><th>Departamento</th><th>Responsável</th><th>Data</th></tr></thead><tbody>{rows.length?rows.map(m=><tr key={m.id}><td><span className={`pill ${m.type==='entrada'?'in':'out'}`}>{m.type}</span></td><td><b>{m.product}</b><small className="subline">{m.barcode}</small></td><td>{qty(m.quantity)}</td><td>{m.department||'—'}</td><td>{m.employee}</td><td>{new Date(m.date).toLocaleString('pt-BR')}</td></tr>):<tr><td colSpan="5"><Empty text="As movimentações aparecerão aqui."/></td></tr>}</tbody></table></div>}
function ExpiryTable({rows}){return <div className="table-wrap"><table><thead><tr><th>Produto</th><th>Lote</th><th>Validade</th><th>Quantidade</th><th>Situação</th></tr></thead><tbody>{rows.length?rows.map((x,i)=><tr key={i}><td><b>{x.product}</b><small className="subline">{x.barcode}</small></td><td>{x.lot||'—'}</td><td>{new Date(x.expiry_date+'T12:00:00').toLocaleDateString('pt-BR')}</td><td>{qty(x.quantity)}</td><td><span className={`pill ${x.expired?'out':'warning'}`}>{x.expired?'Vencido':'Atenção'}</span></td></tr>):<tr><td colSpan="5"><Empty text="Nenhum lote listado neste período."/></td></tr>}</tbody></table></div>}
function StockTable({api}){const [rows,setRows]=useState([]);useEffect(()=>{api('/stock/summary').then(setRows).catch(()=>{})},[]);return <div className="table-wrap"><table><thead><tr><th>Produto</th><th>Código</th><th>Saldo</th><th>Mínimo</th><th>Situação</th></tr></thead><tbody>{rows.length?rows.map(x=><tr key={x.product_id}><td><b>{x.name}</b></td><td className="mono">{x.barcode}</td><td>{qty(x.stock)}</td><td>{qty(x.minimum)}</td><td><span className={`pill ${x.low_stock?'warning':'in'}`}>{x.low_stock?'Estoque baixo':'Normal'}</span></td></tr>):<tr><td colSpan="5"><Empty text="Nenhum saldo disponível."/></td></tr>}</tbody></table></div>}
function ActionLanding({icon:Icon,title,desc,action,onClick}){return <div className="action-landing"><div className="landing-icon"><Icon size={30}/></div><h2>{title}</h2><p>{desc}</p><button className="primary" onClick={onClick}><Plus size={17}/>{action}</button><div className="hint"><ScanBarcode size={16}/> Dica: o leitor USB funciona como teclado. Clique no campo e bipe o produto.</div></div>}

function DepartmentReport({api,notify,departments,onRefresh}){
 const [period,setPeriod]=useState('day'),[data,setData]=useState({departments:[]}),[loading,setLoading]=useState(false)
 async function load(p=period){setLoading(true);try{setData(await api(`/department-consumption?period=${p}`))}catch(e){notify(e.message)}finally{setLoading(false)}}
 useEffect(()=>{load('day')},[])
 const grouped=new Map(data.departments.map(d=>[d.department_id,d]))
 return <div className="dept-report">
  <div className="period-tabs">{[['day','Hoje'],['week','Esta semana'],['month','Este mês']].map(([v,l])=><button key={v} className={period===v?'selected':''} onClick={()=>{setPeriod(v);load(v)}}>{l}</button>)}</div>
  {loading?<p className="muted">Carregando relatório...</p>:!departments.length?<div className="empty"><Users size={24}/>Nenhum departamento cadastrado. Crie os setores para começar.</div>:
   departments.map(d=>{const report=grouped.get(d.id);return <div className="department-card" key={d.id}><div className="department-card-head"><div className="dept-avatar"><Users size={18}/></div><div><b>{d.name}</b><small>{report?.items?.length||0} produtos retirados no período</small></div><span className="dept-total">{money(report?.total_cost||0)}</span></div>
    {report?.items?.length?<div className="dept-items">{report.items.map((x,i)=><div className="dept-item" key={i}><span>{x.product}<small className="subline">{Number(x.quantity).toLocaleString('pt-BR')} {x.unit}</small></span><b>{money(x.total_cost||0)}</b></div>)}</div>:<p className="dept-empty">Nenhuma retirada registrada neste período.</p>}
   </div>})}
  <div className="dept-footnote">O custo é calculado pelo valor informado na entrada de cada lote. Lotes antigos, sem custo cadastrado, aparecem com custo R$ 0,00 até novas entradas serem registradas com valor.</div>
 </div>
}

function Employees({api,notify,role}){const [rows,setRows]=useState([]),[name,setName]=useState(''),[password,setPassword]=useState('');async function load(){try{setRows(await api('/employees'))}catch(e){notify(e.message)}}useEffect(()=>{load()},[]);async function add(e){e.preventDefault();try{await api('/employees',{method:'POST',body:JSON.stringify({name,password})});setName('');setPassword('');notify('Funcionário cadastrado.');load()}catch(e){notify(e.message)}}async function disable(id){try{await api(`/employees/${id}/deactivate`,{method:'PATCH'});notify('Acesso bloqueado.');load()}catch(e){notify(e.message)}}return <div className="dashboard-grid employees-grid"><section className="panel"><div className="panel-head"><div><h3>Novo funcionário</h3><p>Crie uma senha individual para cada pessoa.</p></div></div><form className="employee-form" onSubmit={add}><label>Nome<input required value={name} onChange={e=>setName(e.target.value)} placeholder="Nome do funcionário"/></label><label>Senha individual<input required minLength="6" type="password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="Mínimo de 6 caracteres"/></label><button className="primary">Cadastrar funcionário</button></form></section><section className="panel"><div className="panel-head"><div><h3>Equipe cadastrada</h3><p>Gerencie os acessos da loja.</p></div></div>{rows.map(x=><div className="employee-row" key={x.id}><div className="user-avatar">{x.name.slice(0,1)}</div><div><b>{x.name}</b><small>{x.role==='admin'?'Administrador':'Funcionário'} · {x.active?'Ativo':'Bloqueado'}</small></div>{x.role!=='admin'&&x.active&&<button className="text-btn danger" onClick={()=>disable(x.id)}>Bloquear</button>}</div>)}</section></div>}
createRoot(document.getElementById('root')).render(<App/>)
