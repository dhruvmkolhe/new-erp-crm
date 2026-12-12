import supabase from './_db.js';
import {
  cors,
  readBody,
  pick,
  guard,
  licenseGuard,
  logAudit,
  list,
  insertRow,
  updateRow,
  deleteRow,
  nextDocNo,
  num,
  insertRows,
} from './_lib.js';

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    const payload = readBody(req);
    const resource = String(req.query.resource || '');

    /* ------------------------------------------------------------ READ */
    if (req.method === 'GET') {
      if (resource === 'accounts') {
        const [accounts, lines, entries] = await Promise.all([
          list('accounts', { order: 'code' }),
          list('journal_lines'),
          list('journal_entries', { filters: { status: 'posted' } }),
        ]);
        const postedIds = new Set(entries.map((e) => e.id));
        const byAccount = new Map();
        for (const l of lines) {
          if (!postedIds.has(l.journal_id)) continue;
          let agg = byAccount.get(l.account_id);
          if (!agg) byAccount.set(l.account_id, (agg = { debit: 0, credit: 0 }));
          agg.debit += num(l.debit);
          agg.credit += num(l.credit);
        }
        return res.status(200).json(
          accounts.map((a) => {
            const { debit, credit } = byAccount.get(a.id) || { debit: 0, credit: 0 };
            const balance =
              a.type === 'asset' || a.type === 'expense' ? debit - credit : credit - debit;
            return {
              ...a,
              debit: Number(debit.toFixed(2)),
              credit: Number(credit.toFixed(2)),
              balance: Number(balance.toFixed(2)),
            };
          }),
        );
      }

      if (resource === 'journal_entries') {
        const [entries, lines, accounts] = await Promise.all([
          list('journal_entries', { order: 'entry_date', ascending: false }),
          list('journal_lines'),
          list('accounts'),
        ]);
        const accountById = new Map(accounts.map((a) => [a.id, a]));
        const linesByEntry = new Map();
        for (const l of lines) {
          const arr = linesByEntry.get(l.journal_id);
          if (arr) arr.push(l);
          else linesByEntry.set(l.journal_id, [l]);
        }
        return res.status(200).json(
          entries.map((e) => {
            const entryLines = (linesByEntry.get(e.id) || []).map((l) => ({
              ...l,
              account_code: accountById.get(l.account_id)?.code,
              account_name: accountById.get(l.account_id)?.name,
            }));
            return {
              ...e,
              lines: entryLines,
              total_debit: Number(
                entryLines.reduce((acc, l) => acc + num(l.debit), 0).toFixed(2),
              ),
            };
          }),
        );
      }

      if (resource === 'financials') {
        const [accounts, entries, lines] = await Promise.all([
          list('accounts', { order: 'code' }),
          list('journal_entries', { filters: { status: 'posted' } }),
          list('journal_lines'),
        ]);
        const postedIds = new Set(entries.map((e) => e.id));
        const relevant = lines.filter((l) => postedIds.has(l.journal_id));

        const byAccount = {};
        relevant.forEach((l) => {
          if (!byAccount[l.account_id]) byAccount[l.account_id] = { debit: 0, credit: 0 };
          byAccount[l.account_id].debit += num(l.debit);
          byAccount[l.account_id].credit += num(l.credit);
        });

        const build = (types) =>
          accounts
            .filter((a) => types.includes(a.type))
            .map((a) => {
              const t = byAccount[a.id] || { debit: 0, credit: 0 };
              const balance =
                a.type === 'asset' || a.type === 'expense' ? t.debit - t.credit : t.credit - t.debit;
              return {
                id: a.id,
                code: a.code,
                name: a.name,
                type: a.type,
                group_name: a.group_name,
                debit: Number(t.debit.toFixed(2)),
                credit: Number(t.credit.toFixed(2)),
                balance: Number(balance.toFixed(2)),
              };
            })
            .filter((a) => a.balance !== 0 || a.type === 'equity');

        const income = build(['income']);
        const expense = build(['expense']);
        const assets = build(['asset']);
        const liabilities = build(['liability']);
        const equity = build(['equity']);

        const totalIncome = income.reduce((acc, a) => acc + a.balance, 0);
        const totalExpense = expense.reduce((acc, a) => acc + a.balance, 0);
        const netProfit = totalIncome - totalExpense;

        // The current period result belongs to equity until it is closed to retained earnings.
        if (Math.abs(netProfit) > 0.005) {
          equity.push({
            id: 0,
            code: '3200',
            name: 'Current Year Earnings',
            type: 'equity',
            group_name: 'Equity',
            debit: 0,
            credit: 0,
            balance: Number(netProfit.toFixed(2)),
          });
        }

        const totalAssets = assets.reduce((acc, a) => acc + a.balance, 0);
        const totalLiabilities = liabilities.reduce((acc, a) => acc + a.balance, 0);
        const totalEquity = equity.reduce((acc, a) => acc + a.balance, 0);

        const trialBalance = accounts
          .map((a) => {
            const t = byAccount[a.id] || { debit: 0, credit: 0 };
            return {
              code: a.code,
              name: a.name,
              type: a.type,
              debit: Number(t.debit.toFixed(2)),
              credit: Number(t.credit.toFixed(2)),
              balance: Number((a.type === 'asset' || a.type === 'expense' ? t.debit - t.credit : t.credit - t.debit).toFixed(2)),
            };
          })
          .filter((a) => a.debit !== 0 || a.credit !== 0);

        return res.status(200).json({
          profit_loss: {
            income,
            expense,
            total_income: Number(totalIncome.toFixed(2)),
            total_expense: Number(totalExpense.toFixed(2)),
            net_profit: Number(netProfit.toFixed(2)),
          },
          balance_sheet: {
            assets,
            liabilities,
            equity,
            total_assets: Number(totalAssets.toFixed(2)),
            total_liabilities: Number(totalLiabilities.toFixed(2)),
            total_equity: Number(totalEquity.toFixed(2)),
            balanced: Math.abs(totalAssets - (totalLiabilities + totalEquity)) < 0.05,
          },
          trial_balance: trialBalance,
          generated_at: new Date().toISOString(),
        });
      }

      if (resource === 'ledger') {
        const accountId = Number(req.query.account_id);
        const [lines, entries, account] = await Promise.all([
          list('journal_lines', { filters: { account_id: accountId } }),
          list('journal_entries'),
          list('accounts', { filters: { id: accountId }, limit: 1 }),
        ]);
        const entryById = new Map(entries.map((e) => [e.id, e]));
        const sorted = [...lines].sort((a, b) =>
          String(entryById.get(a.journal_id)?.entry_date ?? '').localeCompare(
            String(entryById.get(b.journal_id)?.entry_date ?? ''),
          ),
        );
        let running = 0;
        const rows = sorted.map((l) => {
          const entry = entryById.get(l.journal_id);
          running +=
            account[0]?.type === 'asset' || account[0]?.type === 'expense'
              ? num(l.debit) - num(l.credit)
              : num(l.credit) - num(l.debit);
          return { ...l, journal_no: entry?.journal_no, entry_date: entry?.entry_date, description: l.description || entry?.description, running_balance: Number(running.toFixed(2)) };
        });
        return res.status(200).json({ account: account[0] || null, lines: rows });
      }

      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    /* ---------------------------------------------------------- CREATE */
    if (req.method === 'POST') {

      if (resource === 'account') {
        const ctx = await guard(req, res, 'accounting.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const data = pick(payload, ['code', 'name', 'type', 'group_name', 'active']);
        if (!data.code || !data.name || !data.type) {
          return res.status(400).json({ error: 'Code, name and type are required.' });
        }
        data.created_at = new Date().toISOString();
        const row = await insertRow('accounts', data);
        await logAudit({
          module: 'accounting',
          entity: 'account',
          action: 'CREATED',
          entityId: row.id,
          userEmail: ctx.user.email,
          details: { code: row.code, name: row.name },
        });
        return res.status(201).json(row);
      }

      if (resource === 'journal') {
        const ctx = await guard(req, res, 'accounting.manage');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const lines = (payload.lines || []).map((l) => ({
          account_id: Number(l.account_id),
          debit: num(l.debit),
          credit: num(l.credit),
          description: l.description || '',
          partner: l.partner || '',
        }));
        if (lines.length < 2) {
          return res.status(400).json({ error: 'A journal entry needs at least two lines.' });
        }
        const totalDebit = lines.reduce((acc, l) => acc + l.debit, 0);
        const totalCredit = lines.reduce((acc, l) => acc + l.credit, 0);
        if (Math.abs(totalDebit - totalCredit) > 0.01) {
          return res.status(400).json({
            error: `Entry is not balanced. Debits (${totalDebit.toFixed(2)}) do not equal credits (${totalCredit.toFixed(2)}).`,
          });
        }
        const journalNo = await nextDocNo('journal_entries', 'journal_no', 'JE');
        const entry = await insertRow('journal_entries', {
          journal_no: journalNo,
          entry_date: payload.entry_date || new Date().toISOString().slice(0, 10),
          description: payload.description || 'Manual journal entry',
          reference: payload.reference || '',
          status: payload.status === 'posted' ? 'draft' : 'draft',
          source: payload.source || 'manual',
          created_by: ctx.user.email,
          created_at: new Date().toISOString(),
        });
        await insertRows('journal_lines', lines.map((line) => ({ journal_id: entry.id, ...line })));
        await logAudit({
          module: 'accounting',
          entity: 'journal_entry',
          action: 'CREATED',
          entityId: entry.id,
          userEmail: ctx.user.email,
          details: { journal_no: journalNo, amount: totalDebit },
        });
        return res.status(201).json(entry);
      }

      if (resource === 'post') {
        const ctx = await guard(req, res, 'accounting.post');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const entries = await list('journal_entries', { filters: { id: Number(payload.id) }, limit: 1 });
        if (!entries[0]) return res.status(404).json({ error: 'Journal entry not found.' });
        if (entries[0].status === 'posted') {
          return res.status(400).json({ error: 'This entry is already posted.' });
        }
        const row = await updateRow('journal_entries', entries[0].id, {
          status: 'posted',
          posted_at: new Date().toISOString(),
        });
        await logAudit({
          module: 'accounting',
          entity: 'journal_entry',
          action: 'POSTED',
          entityId: entries[0].id,
          userEmail: ctx.user.email,
          details: { journal_no: entries[0].journal_no },
        });
        return res.status(200).json(row);
      }

      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    /* ---------------------------------------------------------- UPDATE */
    if (req.method === 'PUT') {
      const ctx = await guard(req, res, 'accounting.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id, ...rest } = payload;
      if (!id) return res.status(400).json({ error: 'id is required.' });

      if (resource === 'journal_lines') {
        const entries = await list('journal_entries', { filters: { id: Number(payload.journal_id) }, limit: 1 });
        if (!entries[0]) return res.status(404).json({ error: 'Journal entry not found.' });
        if (entries[0].status === 'posted') {
          return res.status(400).json({ error: 'Posted entries cannot be edited. Reverse it instead.' });
        }
        await supabase.from('journal_lines').delete().eq('journal_id', Number(payload.journal_id));
        await insertRows(
          'journal_lines',
          (payload.lines || []).map((line) => ({
            journal_id: Number(payload.journal_id),
            account_id: Number(line.account_id),
            debit: num(line.debit),
            credit: num(line.credit),
            description: line.description || '',
            partner: line.partner || '',
          })),
        );
        const row = await updateRow('journal_entries', Number(payload.journal_id), {
          description: rest.description ?? entries[0].description,
          reference: rest.reference ?? entries[0].reference,
          entry_date: rest.entry_date ?? entries[0].entry_date,
        });
        await logAudit({
          module: 'accounting',
          entity: 'journal_entry',
          action: 'UPDATED',
          entityId: Number(payload.journal_id),
          userEmail: ctx.user.email,
          details: { lines: (payload.lines || []).length },
        });
        return res.status(200).json(row);
      }

      const data = pick(rest, ['code', 'name', 'type', 'group_name', 'active']);
      const row = await updateRow('accounts', id, data);
      await logAudit({
        module: 'accounting',
        entity: 'account',
        action: 'UPDATED',
        entityId: id,
        userEmail: ctx.user.email,
        details: data,
      });
      return res.status(200).json(row);
    }

    /* ---------------------------------------------------------- DELETE */
    if (req.method === 'DELETE') {
      const ctx = await guard(req, res, 'accounting.manage');
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id } = payload;
      if (resource === 'journal') {
        const entries = await list('journal_entries', { filters: { id: Number(id) }, limit: 1 });
        if (entries[0]?.status === 'posted') {
          return res.status(400).json({ error: 'Posted entries cannot be deleted. Reverse the entry instead.' });
        }
        await supabase.from('journal_lines').delete().eq('journal_id', Number(id));
        await deleteRow('journal_entries', id);
      } else {
        await deleteRow('accounts', id);
      }
      await logAudit({
        module: 'accounting',
        entity: resource === 'journal' ? 'journal_entry' : 'account',
        action: 'DELETED',
        entityId: id,
        userEmail: ctx.user.email,
        details: {},
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[accounting] error', err);
    return res.status(500).json({ error: err.message });
  }
}
