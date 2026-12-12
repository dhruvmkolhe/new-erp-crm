import { useEffect, useMemo, useState } from 'react';
import { Loader2, Plus, Trash2 } from 'lucide-react';
import { z } from 'zod';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Label } from './ui/label';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';
import { formatCurrency } from '../lib/utils';
import type { FieldDef } from './EntityDialog';

export type DocProduct = {
  id: number;
  sku: string;
  name: string;
  price: number;
  cost: number;
  tax_rate: number;
  uom?: string;
};

type LineRow = {
  product_id: string;
  qty: string;
  rate: string;
  tax_rate: string;
};

export type DocumentDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  submitLabel?: string;
  headerFields: FieldDef[];
  headerSchema: z.ZodType<Record<string, unknown>>;
  initial: Record<string, unknown>;
  products: DocProduct[];
  onSubmit: (values: { header: Record<string, unknown>; items: LineRow[] }) => Promise<void> | void;
  hideRates?: boolean;
  wide?: boolean;
};

export function DocumentDialog({
  open,
  onOpenChange,
  title,
  description,
  submitLabel = 'Create document',
  headerFields,
  headerSchema,
  initial,
  products,
  onSubmit,
  hideRates = false,
  wide = true,
}: DocumentDialogProps) {
  const [header, setHeader] = useState<Record<string, unknown>>(initial);
  const [items, setItems] = useState<LineRow[]>([
    { product_id: '', qty: '1', rate: '', tax_rate: '18' },
  ]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setHeader({ ...initial });
      setItems([{ product_id: '', qty: '1', rate: '', tax_rate: '18' }]);
      setErrors({});
      setFormError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const productMap = useMemo(
    () => Object.fromEntries(products.map((p) => [String(p.id), p])),
    [products],
  );

  const totals = useMemo(() => {
    let subtotal = 0;
    let tax = 0;
    items.forEach((item) => {
      const amount = (Number(item.qty) || 0) * (Number(item.rate) || 0);
      subtotal += amount;
      tax += (amount * (Number(item.tax_rate) || 0)) / 100;
    });
    return { subtotal, tax, total: subtotal + tax };
  }, [items]);

  const setHeaderValue = (name: string, value: unknown) => {
    setHeader((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const setItem = (index: number, patch: Partial<LineRow>) => {
    setItems((prev) => prev.map((item, i) => (i === index ? { ...item, ...patch } : item)));
  };

  const pickProduct = (index: number, productId: string) => {
    const product = productMap[productId];
    setItems((prev) =>
      prev.map((item, i) =>
        i === index
          ? {
              ...item,
              product_id: productId,
              rate: item.rate || (product ? String(product.price) : ''),
              tax_rate: product ? String(product.tax_rate) : item.tax_rate,
            }
          : item,
      ),
    );
  };

  const addLine = () =>
    setItems((prev) => [...prev, { product_id: '', qty: '1', rate: '', tax_rate: '18' }]);

  const removeLine = (index: number) =>
    setItems((prev) => (prev.length === 1 ? prev : prev.filter((_, i) => i !== index)));

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = headerSchema.safeParse(header);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => {
        const key = issue.path.join('.') || '_';
        if (!next[key]) next[key] = issue.message;
      });
      setErrors(next);
      return;
    }
    if (!items.length || items.some((i) => !i.product_id || Number(i.qty) <= 0)) {
      setFormError('Every line needs a product and a quantity greater than zero.');
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit({ header: parsed.data as Record<string, unknown>, items });
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Unable to save the document');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={wide ? 'sm:max-w-4xl' : 'sm:max-w-lg'}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-5">
          {formError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            {headerFields.map((field) => (
              <div key={field.name} className={field.colSpan === 2 ? 'sm:col-span-2' : ''}>
                <Label htmlFor={field.name}>
                  {field.label}
                  {field.required && <span className="ml-0.5 text-destructive">*</span>}
                </Label>
                {field.type === 'select' ? (
                  <Select
                    value={String(header[field.name] ?? '')}
                    onValueChange={(v) => setHeaderValue(field.name, v)}
                  >
                    <SelectTrigger id={field.name}>
                      <SelectValue placeholder={field.placeholder ?? 'Select…'} />
                    </SelectTrigger>
                    <SelectContent>
                      {(field.options ?? []).map((o) => (
                        <SelectItem key={o.value} value={o.value}>
                          {o.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                ) : field.type === 'textarea' ? (
                  <textarea
                    id={field.name}
                    rows={2}
                    value={String(header[field.name] ?? '')}
                    onChange={(e) => setHeaderValue(field.name, e.target.value)}
                    placeholder={field.placeholder}
                    className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  />
                ) : (
                  <Input
                    id={field.name}
                    type={field.type}
                    value={String(header[field.name] ?? '')}
                    placeholder={field.placeholder}
                    onChange={(e) => setHeaderValue(field.name, e.target.value)}
                  />
                )}
                {errors[field.name] && (
                  <p className="mt-1 text-xs font-medium text-destructive">{errors[field.name]}</p>
                )}
              </div>
            ))}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <p className="text-sm font-medium">Line items</p>
              <Button type="button" variant="outline" size="sm" onClick={addLine}>
                <Plus /> Add line
              </Button>
            </div>
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full text-sm">
                <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
                  <tr>
                    <th className="px-3 py-2 text-left">Product</th>
                    <th className="px-3 py-2 text-right">Qty</th>
                    <th className="px-3 py-2 text-right">Rate</th>
                    <th className="px-3 py-2 text-right">Tax %</th>
                    <th className="px-3 py-2 text-right">Amount</th>
                    <th className="w-10" />
                  </tr>
                </thead>
                <tbody>
                  {items.map((item, index) => {
                    const product = productMap[item.product_id];
                    const amount = (Number(item.qty) || 0) * (Number(item.rate) || 0);
                    return (
                      <tr key={index} className="border-t">
                        <td className="px-2 py-1.5">
                          <Select value={item.product_id} onValueChange={(v) => pickProduct(index, v)}>
                            <SelectTrigger className="h-8 min-w-[220px]">
                              <SelectValue placeholder="Select product" />
                            </SelectTrigger>
                            <SelectContent>
                              {products.map((p) => (
                                <SelectItem key={p.id} value={String(p.id)}>
                                  {p.sku} — {p.name}
                                </SelectItem>
                              ))}
                            </SelectContent>
                          </Select>
                        </td>
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            min={1}
                            step="1"
                            value={item.qty}
                            onChange={(e) => setItem(index, { qty: e.target.value })}
                            className="h-8 w-20 text-right"
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={item.rate}
                            disabled={hideRates}
                            onChange={(e) => setItem(index, { rate: e.target.value })}
                            className="h-8 w-24 text-right"
                            placeholder={product ? String(product.price) : '0'}
                          />
                        </td>
                        <td className="px-2 py-1.5">
                          <Input
                            type="number"
                            min={0}
                            step="0.01"
                            value={item.tax_rate}
                            onChange={(e) => setItem(index, { tax_rate: e.target.value })}
                            className="h-8 w-20 text-right"
                          />
                        </td>
                        <td className="px-3 py-1.5 text-right tabular">{formatCurrency(amount)}</td>
                        <td className="px-2 py-1.5">
                          <Button
                            type="button"
                            variant="ghost"
                            size="icon-sm"
                            onClick={() => removeLine(index)}
                            aria-label="Remove line"
                          >
                            <Trash2 className="text-destructive" />
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="flex justify-end">
              <dl className="w-64 space-y-1 text-sm">
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Subtotal</dt>
                  <dd className="tabular">{formatCurrency(totals.subtotal)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-muted-foreground">Tax</dt>
                  <dd className="tabular">{formatCurrency(totals.tax)}</dd>
                </div>
                <div className="flex justify-between border-t pt-1 text-base font-semibold">
                  <dt>Total</dt>
                  <dd className="tabular">{formatCurrency(totals.total)}</dd>
                </div>
              </dl>
            </div>
          </div>

          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)} disabled={submitting}>
              Cancel
            </Button>
            <Button type="submit" disabled={submitting}>
              {submitting && <Loader2 className="animate-spin" />}
              {submitLabel}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
