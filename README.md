# ControlStock | Etapa 5: Custos por departamento

## O que esta etapa acrescenta

Esta etapa mantém o cadastro e os relatórios de departamentos da Etapa 4 e acrescenta o cálculo do custo consumido por setor, usando o custo unitário registrado em cada lote de entrada.

- Cadastro de departamentos pelo administrador (ex.: Cozinha, Churrasco, Padaria, Restaurante).
- Toda saída exige a seleção do departamento responsável.
- A saída reduz o estoque geral e grava o departamento, produto, quantidade, funcionário e data.
- Relatório de consumo por departamento em três períodos: hoje, semana atual e mês atual.
- Dentro de cada departamento, o relatório lista produtos, quantidades e custo consumido em reais.
- Cada entrada registra o custo unitário de compra por lote; a saída leva esse custo para o relatório, preservando o valor histórico mesmo quando o preço muda.
- Histórico geral passa a mostrar o departamento da retirada.
- Migração automática simples para adicionar `department_id` e `unit_cost` em bases anteriores, quando aplicável.

## Como executar

### 1. Backend
Use o backend desta pasta, que substitui o `app.py` anterior.

Dentro de `backend`:
```bash
python -m venv .venv
```
No Windows:
```powershell
.venv\Scripts\activate
```
Instale e rode:
```bash
pip install -r requirements.txt
uvicorn app:app --reload
```
A API ficará em `http://127.0.0.1:8000/docs`.

### 2. Frontend
Em outro terminal, dentro de `frontend`:
```bash
npm install
```
Copie `.env.example` para `.env` e deixe:
```env
VITE_API_URL=http://127.0.0.1:8000
```
Depois:
```bash
npm run dev
```
Abra o endereço local mostrado pelo Vite.

## Primeiro uso

Se ainda não criou a loja, use `POST /setup` na documentação da API.
Entre no frontend com o nome do estabelecimento e a senha do administrador.

No menu **Departamentos**, crie os setores:
- Cozinha
- Churrasco
- Padaria
- Restaurante

Depois, em **Saída de mercadoria**, informe/bipe o produto, a quantidade e escolha o departamento. Ao dar entrada em uma compra, informe também o custo unitário pago. O sistema registra o consumo nesse setor.

## Relatórios
No menu **Departamentos**, selecione:
- Hoje
- Esta semana
- Este mês

O relatório mostra cada departamento, produtos, quantidades e custo total em reais no período selecionado. O custo considera o valor unitário informado na entrada de cada lote. Lotes antigos sem custo ficam com R$ 0,00 no relatório.

## Regras importantes
- A entrada de mercadoria continua sendo entrada no estoque geral.
- A saída é consumo interno e precisa estar ligada a um departamento.
- O estoque geral é reduzido uma única vez; o relatório por departamento apenas classifica essa saída.
- O administrador cria departamentos. Funcionários podem registrar saídas nos departamentos ativos.
- Departamentos desativados deixam de aparecer para novas retiradas, mas o histórico antigo permanece.

## Observações de teste e produção
Esta é uma versão de desenvolvimento. Para produção, configurar PostgreSQL, HTTPS, backup, segredo JWT forte, CORS com domínio real do frontend, controle de concorrência e testes de ponta a ponta. O sistema ainda não está publicado na internet.


## Estado desta versão

Pacote de desenvolvimento revisado: a sintaxe Python do backend foi validada e os campos/rotas de custo foram conferidos no frontend. A compilação completa do frontend e os testes integrados ainda precisam ser executados. Esta versão não está publicada na nuvem e não deve ser usada como sistema de produção.
