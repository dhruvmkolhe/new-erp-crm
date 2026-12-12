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
  num,
  insertRows,
} from './_lib.js';

const RESOURCES = {
  employees: {
    table: 'employees',
    fields: ['code', 'name', 'email', 'phone', 'department', 'designation', 'date_joined', 'salary', 'status', 'manager', 'address', 'gender'],
    perm: 'hr.manage',
  },
  attendance: {
    table: 'attendance',
    fields: ['employee_id', 'work_date', 'status', 'check_in', 'check_out', 'hours', 'notes'],
    perm: 'hr.manage',
  },
  leave_requests: {
    table: 'leave_requests',
    fields: ['employee_id', 'leave_type', 'start_date', 'end_date', 'days', 'status', 'reason', 'applied_on'],
    perm: 'hr.manage',
  },
  payroll_slips: {
    table: 'payroll_slips',
    fields: ['employee_id', 'period', 'basic', 'hra', 'allowances', 'deductions', 'tax', 'net', 'status', 'paid_on'],
    perm: 'hr.payroll',
  },
};

const TABLE_OF = {
  employees: 'employees',
  attendance: 'attendance',
  leave_requests: 'leave_requests',
  payroll_slips: 'payroll_slips',
};

export default async function handler(req, res) {
  if (cors(req, res)) return;

  try {
    const payload = readBody(req);
    const resource = String(req.query.resource || '');

    if (req.method === 'GET') {
      if (resource === 'employees') {
        const employees = await list('employees', { order: 'name' });
        const slips = await list('payroll_slips');
        const attendance = await list('attendance');
        return res.status(200).json(
          employees.map((e) => {
            const rows = attendance.filter((a) => a.employee_id === e.id);
            const last = slips.filter((s) => s.employee_id === e.id).sort((a, b) => String(b.period).localeCompare(String(a.period)))[0];
            return {
              ...e,
              attendance_days: rows.length,
              present_days: rows.filter((a) => a.status === 'present').length,
              last_net: last ? num(last.net) : 0,
              last_period: last?.period ?? null,
            };
          }),
        );
      }
      if (resource === 'attendance') {
        return res.status(200).json(
          await list('attendance', {
            select: '*, employees(name, code, department)',
            order: 'work_date',
            ascending: false,
            limit: 500,
          }),
        );
      }
      if (resource === 'leave_requests') {
        return res.status(200).json(
          await list('leave_requests', {
            select: '*, employees(name, code, department)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      if (resource === 'payroll_slips') {
        return res.status(200).json(
          await list('payroll_slips', {
            select: '*, employees(name, code, department, designation)',
            order: 'id',
            ascending: false,
          }),
        );
      }
      return res.status(400).json({ error: `Unknown resource "${resource}"` });
    }

    if (req.method === 'POST') {

      if (resource === 'generate_payroll') {
        const ctx = await guard(req, res, 'hr.payroll');
        if (!ctx) return;
        if (!(await licenseGuard(res))) return;
        const period = String(payload.period || '');
        if (!period) return res.status(400).json({ error: 'A payroll period is required (e.g. 2026-12).' });
        const existing = await list('payroll_slips', { filters: { period } });
        if (existing.length) {
          return res.status(400).json({ error: `Payroll for ${period} has already been generated.` });
        }
        const employees = await list('employees', { filters: { status: 'active' } });
        let total = 0;
        const now = new Date().toISOString();
        const slips = employees.map((employee) => {
          const monthly = num(employee.salary) / 12;
          const basic = Number(monthly.toFixed(2));
          const hra = Number((basic * 0.4).toFixed(2));
          const allowances = Number((basic * 0.1).toFixed(2));
          const deductions = Number((basic * 0.05).toFixed(2));
          const tax = Number((basic * 0.08).toFixed(2));
          const net = Number((basic + hra + allowances - deductions - tax).toFixed(2));
          total += net;
          return {
            employee_id: employee.id,
            period,
            basic,
            hra,
            allowances,
            deductions,
            tax,
            net,
            status: 'pending',
            paid_on: null,
            created_at: now,
          };
        });
        await insertRows('payroll_slips', slips);
        await logAudit({
          module: 'hr',
          entity: 'payroll',
          action: 'GENERATED',
          userEmail: ctx.user.email,
          details: { period, employees: employees.length, total },
        });
        return res.status(201).json({ period, employees: employees.length, total: Number(total.toFixed(2)) });
      }

      const config = RESOURCES[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, config.perm);
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const data = pick(payload, config.fields);
      data.created_at = new Date().toISOString();
      const row = await insertRow(TABLE_OF[resource], data);
      await logAudit({
        module: 'hr',
        entity: resource,
        action: 'CREATED',
        entityId: row.id,
        userEmail: ctx.user.email,
        details: { name: row.name ?? row.employee_id },
      });
      return res.status(201).json(row);
    }

    if (req.method === 'PUT') {
      const config = RESOURCES[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, config.perm);
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id, ...rest } = payload;
      if (!id) return res.status(400).json({ error: 'id is required.' });
      const row = await updateRow(TABLE_OF[resource], id, pick(rest, config.fields));
      await logAudit({
        module: 'hr',
        entity: resource,
        action: 'UPDATED',
        entityId: id,
        userEmail: ctx.user.email,
        details: { fields: Object.keys(pick(rest, config.fields)) },
      });
      return res.status(200).json(row);
    }

    if (req.method === 'DELETE') {
      const config = RESOURCES[resource];
      if (!config) return res.status(400).json({ error: `Unknown resource "${resource}"` });
      const ctx = await guard(req, res, config.perm);
      if (!ctx) return;
      if (!(await licenseGuard(res))) return;
      const { id } = payload;
      try {
        await deleteRow(TABLE_OF[resource], id);
      } catch {
        return res.status(409).json({ error: 'This record is referenced elsewhere and cannot be deleted.' });
      }
      await logAudit({
        module: 'hr',
        entity: resource,
        action: 'DELETED',
        entityId: id,
        userEmail: ctx.user.email,
        details: {},
      });
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (err) {
    console.error('[hr] error', err);
    return res.status(500).json({ error: err.message });
  }
}
