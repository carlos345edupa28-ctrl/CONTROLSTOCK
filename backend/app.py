import os
from datetime import datetime, timedelta, date
from decimal import Decimal
from typing import Optional

from fastapi import FastAPI, Depends, HTTPException, status
from fastapi.middleware.cors import CORSMiddleware
from fastapi.security import HTTPBearer, HTTPAuthorizationCredentials
from pydantic import BaseModel, Field, ConfigDict
from sqlalchemy import (
    create_engine, String, Integer, Date, DateTime, ForeignKey, Numeric,
    Boolean, Text, func, select
)
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship, sessionmaker, Session
from sqlalchemy.exc import IntegrityError
from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from jose import jwt, JWTError

DATABASE_URL = os.getenv("DATABASE_URL", "sqlite:///./controlstock.db")
SECRET_KEY = os.getenv("SECRET_KEY", "CHANGE_THIS_SECRET_BEFORE_DEPLOY")
ALGORITHM = "HS256"
TOKEN_HOURS = 12

connect_args = {"check_same_thread": False} if DATABASE_URL.startswith("sqlite") else {}
engine = create_engine(DATABASE_URL, connect_args=connect_args, pool_pre_ping=True)
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False)
ph = PasswordHasher()
bearer = HTTPBearer(auto_error=False)

class Base(DeclarativeBase):
    pass

class Company(Base):
    __tablename__ = "companies"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(140), unique=True, index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    password_hash: Mapped[str] = mapped_column(String(255))
    role: Mapped[str] = mapped_column(String(20), default="employee")
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Product(Base):
    __tablename__ = "products"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), index=True)
    barcode: Mapped[str] = mapped_column(String(80), index=True)
    name: Mapped[str] = mapped_column(String(160))
    category: Mapped[Optional[str]] = mapped_column(String(100), nullable=True)
    unit: Mapped[str] = mapped_column(String(20), default="un")
    sale_price: Mapped[Decimal] = mapped_column(Numeric(12, 2), default=Decimal("0"))
    min_stock: Mapped[Decimal] = mapped_column(Numeric(12, 3), default=Decimal("0"))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Department(Base):
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), index=True)
    name: Mapped[str] = mapped_column(String(100))
    active: Mapped[bool] = mapped_column(Boolean, default=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class StockLot(Base):
    __tablename__ = "stock_lots"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    lot_code: Mapped[Optional[str]] = mapped_column(String(80), nullable=True)
    expiry_date: Mapped[Optional[date]] = mapped_column(Date, nullable=True, index=True)
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3), default=Decimal("0"))
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 4), default=Decimal("0"))
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow)

class Movement(Base):
    __tablename__ = "movements"
    id: Mapped[int] = mapped_column(primary_key=True)
    company_id: Mapped[int] = mapped_column(ForeignKey("companies.id"), index=True)
    product_id: Mapped[int] = mapped_column(ForeignKey("products.id"), index=True)
    lot_id: Mapped[Optional[int]] = mapped_column(ForeignKey("stock_lots.id"), nullable=True)
    department_id: Mapped[Optional[int]] = mapped_column(ForeignKey("departments.id"), nullable=True, index=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    kind: Mapped[str] = mapped_column(String(20))
    quantity: Mapped[Decimal] = mapped_column(Numeric(12, 3))
    unit_cost: Mapped[Decimal] = mapped_column(Numeric(12, 4), default=Decimal("0"))
    note: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(DateTime, default=datetime.utcnow, index=True)

Base.metadata.create_all(bind=engine)
# Migração simples para bancos criados na Etapa 2: adiciona a coluna opcional.
from sqlalchemy import inspect
inspector = inspect(engine)
if "movements" in inspector.get_table_names():
    movement_columns = [c["name"] for c in inspector.get_columns("movements")]
    with engine.begin() as conn:
        if "department_id" not in movement_columns:
            conn.exec_driver_sql("ALTER TABLE movements ADD COLUMN department_id INTEGER REFERENCES departments(id)")
        if "unit_cost" not in movement_columns:
            conn.exec_driver_sql("ALTER TABLE movements ADD COLUMN unit_cost NUMERIC(12, 4) NOT NULL DEFAULT 0")
if "stock_lots" in inspector.get_table_names():
    lot_columns = [c["name"] for c in inspector.get_columns("stock_lots")]
    if "unit_cost" not in lot_columns:
        with engine.begin() as conn:
            conn.exec_driver_sql("ALTER TABLE stock_lots ADD COLUMN unit_cost NUMERIC(12, 4) NOT NULL DEFAULT 0")

app = FastAPI(title="ControlStock Cloud API", version="0.3.0",
              description="API de estoque com consumo e custos por departamento.")
allowed_origins = os.getenv("CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173").split(",")
app.add_middleware(
    CORSMiddleware,
    allow_origins=[origin.strip() for origin in allowed_origins if origin.strip()],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

def get_db():
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()

class SetupIn(BaseModel):
    establishment_name: str = Field(min_length=2, max_length=140)
    admin_name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=6, max_length=128)

class LoginIn(BaseModel):
    establishment_name: str
    password: str

class EmployeeIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)
    password: str = Field(min_length=6, max_length=128)

class ProductIn(BaseModel):
    barcode: str = Field(min_length=1, max_length=80)
    name: str = Field(min_length=2, max_length=160)
    category: Optional[str] = None
    unit: str = "un"
    sale_price: Decimal = Field(default=Decimal("0"), ge=0)
    min_stock: Decimal = Field(default=Decimal("0"), ge=0)

class ProductOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)
    id: int
    barcode: str
    name: str
    category: Optional[str]
    unit: str
    sale_price: Decimal
    min_stock: Decimal
    active: bool

class ReceiveIn(BaseModel):
    barcode: str
    quantity: Decimal = Field(gt=0)
    unit_cost: Decimal = Field(default=Decimal("0"), ge=0)
    lot_code: Optional[str] = None
    expiry_date: Optional[date] = None
    note: Optional[str] = None

class WithdrawIn(BaseModel):
    barcode: str
    quantity: Decimal = Field(gt=0)
    department_id: int
    note: Optional[str] = None

class DepartmentIn(BaseModel):
    name: str = Field(min_length=2, max_length=100)

class TokenOut(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    employee_name: str

def make_token(user: User):
    payload = {
        "sub": str(user.id), "company_id": user.company_id, "role": user.role,
        "exp": datetime.utcnow() + timedelta(hours=TOKEN_HOURS)
    }
    return jwt.encode(payload, SECRET_KEY, algorithm=ALGORITHM)

def current_user(credentials: HTTPAuthorizationCredentials = Depends(bearer),
                 db: Session = Depends(get_db)):
    if not credentials:
        raise HTTPException(status_code=401, detail="Faça login para continuar.")
    try:
        payload = jwt.decode(credentials.credentials, SECRET_KEY, algorithms=[ALGORITHM])
        user_id = int(payload["sub"])
    except (JWTError, ValueError, KeyError):
        raise HTTPException(status_code=401, detail="Sessão inválida ou expirada.")
    user = db.get(User, user_id)
    if not user or not user.active:
        raise HTTPException(status_code=401, detail="Usuário inativo ou não encontrado.")
    return user

def admin_only(user: User = Depends(current_user)):
    if user.role != "admin":
        raise HTTPException(status_code=403, detail="Apenas o administrador pode fazer isso.")
    return user

def find_product(db: Session, user: User, barcode: str):
    product = db.scalar(select(Product).where(
        Product.company_id == user.company_id,
        Product.barcode == barcode.strip(),
        Product.active == True
    ))
    if not product:
        raise HTTPException(status_code=404, detail="Produto não encontrado. Cadastre primeiro.")
    return product

@app.get("/")
def home():
    return {"produto": "ControlStock", "api": "online", "versao": "0.2.0"}

@app.post("/setup")
def setup(data: SetupIn, db: Session = Depends(get_db)):
    name = data.establishment_name.strip()
    if db.scalar(select(Company).where(func.lower(Company.name) == name.lower())):
        raise HTTPException(status_code=409, detail="Estabelecimento já cadastrado.")
    company = Company(name=name)
    db.add(company)
    db.flush()
    admin = User(company_id=company.id, name=data.admin_name.strip(),
                 password_hash=ph.hash(data.password), role="admin")
    db.add(admin)
    db.commit()
    return {"message": "Estabelecimento e administrador criados.", "company_id": company.id}

@app.post("/auth/login", response_model=TokenOut)
def login(data: LoginIn, db: Session = Depends(get_db)):
    name = data.establishment_name.strip()
    company = db.scalar(select(Company).where(func.lower(Company.name) == name.lower()))
    if not company:
        raise HTTPException(status_code=401, detail="Estabelecimento ou senha inválidos.")
    users = db.scalars(select(User).where(
        User.company_id == company.id, User.active == True
    )).all()
    matches = []
    for candidate in users:
        try:
            if ph.verify(candidate.password_hash, data.password):
                matches.append(candidate)
        except VerifyMismatchError:
            continue
    if len(matches) != 1:
        raise HTTPException(status_code=401, detail="Estabelecimento ou senha inválidos. As senhas devem ser individuais.")
    user = matches[0]
    return TokenOut(access_token=make_token(user), role=user.role, employee_name=user.name)

@app.post("/employees")
def create_employee(data: EmployeeIn, db: Session = Depends(get_db),
                    admin: User = Depends(admin_only)):
    # A senha individual identifica o funcionário no login simplificado.
    existing = db.scalars(select(User).where(
        User.company_id == admin.company_id, User.active == True
    )).all()
    for person in existing:
        try:
            if ph.verify(person.password_hash, data.password):
                raise HTTPException(status_code=409, detail="Essa senha já está sendo usada por outra pessoa.")
        except VerifyMismatchError:
            pass
    user = User(company_id=admin.company_id, name=data.name.strip(),
                password_hash=ph.hash(data.password), role="employee")
    db.add(user)
    db.commit()
    return {"id": user.id, "name": user.name, "role": user.role}

@app.get("/employees")
def list_employees(db: Session = Depends(get_db), admin: User = Depends(admin_only)):
    people = db.scalars(select(User).where(User.company_id == admin.company_id).order_by(User.name)).all()
    return [{"id": p.id, "name": p.name, "role": p.role, "active": p.active} for p in people]

@app.patch("/employees/{employee_id}/deactivate")
def deactivate_employee(employee_id: int, db: Session = Depends(get_db),
                        admin: User = Depends(admin_only)):
    person = db.scalar(select(User).where(
        User.id == employee_id, User.company_id == admin.company_id
    ))
    if not person or person.role == "admin":
        raise HTTPException(status_code=404, detail="Funcionário não encontrado.")
    person.active = False
    db.commit()
    return {"message": "Acesso do funcionário bloqueado."}


@app.post("/departments")
def create_department(data: DepartmentIn, db: Session = Depends(get_db),
                      admin: User = Depends(admin_only)):
    name = data.name.strip()
    exists = db.scalar(select(Department).where(
        Department.company_id == admin.company_id,
        func.lower(Department.name) == name.lower()
    ))
    if exists:
        raise HTTPException(status_code=409, detail="Esse departamento já existe.")
    department = Department(company_id=admin.company_id, name=name)
    db.add(department)
    db.commit()
    db.refresh(department)
    return {"id": department.id, "name": department.name, "active": department.active}

@app.get("/departments")
def list_departments(db: Session = Depends(get_db), user: User = Depends(current_user)):
    rows = db.scalars(select(Department).where(
        Department.company_id == user.company_id, Department.active == True
    ).order_by(Department.name)).all()
    return [{"id": d.id, "name": d.name, "active": d.active} for d in rows]

@app.patch("/departments/{department_id}/deactivate")
def deactivate_department(department_id: int, db: Session = Depends(get_db),
                          admin: User = Depends(admin_only)):
    department = db.scalar(select(Department).where(
        Department.id == department_id, Department.company_id == admin.company_id
    ))
    if not department:
        raise HTTPException(status_code=404, detail="Departamento não encontrado.")
    department.active = False
    db.commit()
    return {"message": "Departamento desativado."}

@app.get("/department-consumption")
def department_consumption(period: str = "day", db: Session = Depends(get_db),
                           user: User = Depends(current_user)):
    if period not in {"day", "week", "month"}:
        raise HTTPException(status_code=400, detail="Período deve ser day, week ou month.")
    now = datetime.utcnow()
    if period == "day":
        start = datetime(now.year, now.month, now.day)
    elif period == "week":
        today = now.date()
        monday = today - timedelta(days=today.weekday())
        start = datetime.combine(monday, datetime.min.time())
    else:
        start = datetime(now.year, now.month, 1)
    rows = db.execute(
        select(Department.id, Department.name, Product.name, Product.unit,
               func.sum(Movement.quantity), func.sum(Movement.quantity * Movement.unit_cost))
        .join(Movement, Movement.department_id == Department.id)
        .join(Product, Product.id == Movement.product_id)
        .where(Department.company_id == user.company_id,
               Movement.company_id == user.company_id,
               Movement.kind == "saida", Movement.created_at >= start)
        .group_by(Department.id, Department.name, Product.name, Product.unit)
        .order_by(Department.name, Product.name)
    ).all()
    result = {}
    for dep_id, dep_name, product_name, unit, total, total_cost in rows:
        entry = result.setdefault(dep_id, {"department_id": dep_id, "department": dep_name, "items": [], "total_cost": Decimal("0")})
        entry["items"].append({"product": product_name, "quantity": total, "unit": unit, "total_cost": total_cost or Decimal("0")})
        entry["total_cost"] += total_cost or Decimal("0")
    return {"period": period, "from": start, "departments": list(result.values())}

@app.post("/products", response_model=ProductOut)
def create_product(data: ProductIn, db: Session = Depends(get_db),
                   user: User = Depends(current_user)):
    barcode = data.barcode.strip()
    exists = db.scalar(select(Product).where(
        Product.company_id == user.company_id, Product.barcode == barcode
    ))
    if exists:
        raise HTTPException(status_code=409, detail="Já existe um produto com esse código de barras.")
    product = Product(company_id=user.company_id, barcode=barcode, name=data.name.strip(),
        category=data.category, unit=data.unit, sale_price=data.sale_price, min_stock=data.min_stock)
    db.add(product)
    db.commit()
    db.refresh(product)
    return product

@app.get("/products", response_model=list[ProductOut])
def list_products(search: Optional[str] = None, db: Session = Depends(get_db),
                  user: User = Depends(current_user)):
    query = select(Product).where(Product.company_id == user.company_id, Product.active == True)
    if search:
        term = f"%{search.strip()}%"
        query = query.where((Product.name.ilike(term)) | (Product.barcode.ilike(term)))
    return db.scalars(query.order_by(Product.name)).all()

@app.get("/products/barcode/{barcode}")
def product_by_barcode(barcode: str, db: Session = Depends(get_db),
                       user: User = Depends(current_user)):
    product = find_product(db, user, barcode)
    lots = db.scalars(select(StockLot).where(
        StockLot.company_id == user.company_id, StockLot.product_id == product.id
    ).order_by(StockLot.expiry_date.asc().nullslast(), StockLot.id)).all()
    total = sum((lot.quantity for lot in lots), Decimal("0"))
    return {"product": ProductOut.model_validate(product), "stock": total,
            "lots": [{"id": x.id, "lot_code": x.lot_code, "expiry_date": x.expiry_date,
                      "quantity": x.quantity} for x in lots if x.quantity > 0]}

@app.post("/stock/receive")
def receive_stock(data: ReceiveIn, db: Session = Depends(get_db),
                  user: User = Depends(current_user)):
    product = find_product(db, user, data.barcode)
    lot = StockLot(company_id=user.company_id, product_id=product.id,
                   lot_code=data.lot_code, expiry_date=data.expiry_date, quantity=data.quantity, unit_cost=data.unit_cost)
    db.add(lot)
    db.flush()
    db.add(Movement(company_id=user.company_id, product_id=product.id, lot_id=lot.id,
                    user_id=user.id, kind="entrada", quantity=data.quantity, note=data.note))
    db.commit()
    return {"message": "Entrada registrada.", "product": product.name,
            "quantity_added": data.quantity, "lot_id": lot.id}

@app.post("/stock/withdraw")
def withdraw_stock(data: WithdrawIn, db: Session = Depends(get_db),
                   user: User = Depends(current_user)):
    product = find_product(db, user, data.barcode)
    department = db.scalar(select(Department).where(
        Department.id == data.department_id,
        Department.company_id == user.company_id,
        Department.active == True
    ))
    if not department:
        raise HTTPException(status_code=404, detail="Departamento não encontrado ou inativo.")
    # FEFO: consome primeiro os lotes com vencimento mais próximo.
    lots = db.scalars(select(StockLot).where(
        StockLot.company_id == user.company_id,
        StockLot.product_id == product.id,
        StockLot.quantity > 0
    ).order_by(StockLot.expiry_date.asc().nullslast(), StockLot.id).with_for_update()).all()
    available = sum((lot.quantity for lot in lots), Decimal("0"))
    if available < data.quantity:
        raise HTTPException(status_code=409, detail=f"Estoque insuficiente. Disponível: {available} {product.unit}.")
    remaining = data.quantity
    used_lots = []
    for lot in lots:
        if remaining <= 0:
            break
        take = min(lot.quantity, remaining)
        lot.quantity -= take
        remaining -= take
        used_lots.append({"lot_id": lot.id, "quantity": take})
        db.add(Movement(company_id=user.company_id, product_id=product.id, lot_id=lot.id,
                        department_id=department.id, user_id=user.id, kind="saida",
                        quantity=take, unit_cost=lot.unit_cost, note=data.note))
    db.commit()
    return {"message": "Saída registrada.", "product": product.name,
            "quantity_removed": data.quantity, "lots_consumed": used_lots}

@app.get("/stock/summary")
def stock_summary(db: Session = Depends(get_db), user: User = Depends(current_user)):
    products = db.scalars(select(Product).where(
        Product.company_id == user.company_id, Product.active == True
    )).all()
    rows = []
    for p in products:
        qty = db.scalar(select(func.coalesce(func.sum(StockLot.quantity), 0)).where(
            StockLot.company_id == user.company_id, StockLot.product_id == p.id
        ))
        qty = Decimal(str(qty or 0))
        rows.append({"product_id": p.id, "barcode": p.barcode, "name": p.name,
                     "stock": qty, "minimum": p.min_stock,
                     "low_stock": qty <= p.min_stock})
    return rows

@app.get("/stock/expiring")
def expiring_stock(days: int = 30, db: Session = Depends(get_db),
                   user: User = Depends(current_user)):
    if days < 0 or days > 365:
        raise HTTPException(status_code=400, detail="Informe um prazo entre 0 e 365 dias.")
    limit_date = date.today() + timedelta(days=days)
    rows = db.execute(select(StockLot, Product).join(Product, Product.id == StockLot.product_id).where(
        StockLot.company_id == user.company_id, StockLot.quantity > 0,
        StockLot.expiry_date.is_not(None), StockLot.expiry_date <= limit_date
    ).order_by(StockLot.expiry_date)).all()
    return [{"product": p.name, "barcode": p.barcode, "lot": lot.lot_code,
             "expiry_date": lot.expiry_date, "quantity": lot.quantity,
             "expired": lot.expiry_date < date.today()} for lot, p in rows]

@app.get("/movements")
def movement_history(limit: int = 100, db: Session = Depends(get_db),
                     user: User = Depends(current_user)):
    limit = max(1, min(limit, 500))
    rows = db.execute(select(Movement, Product, User, Department).join(
        Product, Product.id == Movement.product_id
    ).join(User, User.id == Movement.user_id).outerjoin(
        Department, Department.id == Movement.department_id
    ).where(Movement.company_id == user.company_id
    ).order_by(Movement.created_at.desc()).limit(limit)).all()
    return [{"id": m.id, "date": m.created_at, "type": m.kind,
             "product": p.name, "barcode": p.barcode, "quantity": m.quantity,
             "employee": u.name, "department": d.name if d else None,
             "note": m.note} for m, p, u, d in rows]

@app.get("/dashboard")
def dashboard(db: Session = Depends(get_db), user: User = Depends(current_user)):
    products_count = db.scalar(select(func.count(Product.id)).where(
        Product.company_id == user.company_id, Product.active == True)) or 0
    stock_value_rows = db.execute(select(StockLot.quantity, Product.sale_price).join(
        Product, Product.id == StockLot.product_id
    ).where(StockLot.company_id == user.company_id)).all()
    total_units = sum((Decimal(str(q)) for q, _ in stock_value_rows), Decimal("0"))
    stock_value = sum((Decimal(str(q)) * Decimal(str(price)) for q, price in stock_value_rows), Decimal("0"))
    low_count = 0
    for p in db.scalars(select(Product).where(Product.company_id == user.company_id, Product.active == True)).all():
        qty = db.scalar(select(func.coalesce(func.sum(StockLot.quantity), 0)).where(
            StockLot.company_id == user.company_id, StockLot.product_id == p.id))
        if Decimal(str(qty or 0)) <= p.min_stock:
            low_count += 1
    expiry_count = db.scalar(select(func.count(StockLot.id)).where(
        StockLot.company_id == user.company_id, StockLot.quantity > 0,
        StockLot.expiry_date <= date.today() + timedelta(days=30))) or 0
    return {"products": products_count, "units_in_stock": total_units,
            "estimated_stock_value": stock_value, "low_stock_products": low_count,
            "lots_expiring_in_30_days": expiry_count}
