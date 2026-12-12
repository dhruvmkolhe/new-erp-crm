import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { z } from 'zod';
import { Loader2 } from 'lucide-react';
import { Button } from './ui/button';
import { Input } from './ui/input';
import { Textarea } from './ui/textarea';
import { Label } from './ui/label';
import { Switch } from './ui/switch';
import { Checkbox } from './ui/checkbox';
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
import { cn } from '../lib/utils';

export type FieldDef = {
  name: string;
  label: string;
  type: 'text' | 'number' | 'textarea' | 'select' | 'switch' | 'checkbox' | 'date';
  options?: { value: string; label: string }[];
  placeholder?: string;
  hint?: string;
  required?: boolean;
  min?: number;
  max?: number;
  step?: number;
  colSpan?: 1 | 2;
};

export type EntityDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  fields: FieldDef[];
  schema: z.ZodType<Record<string, unknown>>;
  initial: Record<string, unknown>;
  onSubmit: (values: Record<string, unknown>) => Promise<void> | void;
  submitLabel?: string;
  wide?: boolean;
  extra?: ReactNode;
};

export function EntityDialog({
  open,
  onOpenChange,
  title,
  description,
  fields,
  schema,
  initial,
  onSubmit,
  submitLabel = 'Save',
  wide = false,
  extra,
}: EntityDialogProps) {
  const [values, setValues] = useState<Record<string, unknown>>(initial);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  useEffect(() => {
    if (open) {
      setValues({ ...initial });
      setErrors({});
      setFormError(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  const setValue = (name: string, value: unknown) => {
    setValues((prev) => ({ ...prev, [name]: value }));
    setErrors((prev) => {
      if (!prev[name]) return prev;
      const next = { ...prev };
      delete next[name];
      return next;
    });
  };

  const gridCols = useMemo(() => {
    const anyWide = fields.some((f) => f.colSpan === 2);
    return anyWide ? 'sm:grid-cols-2' : 'sm:grid-cols-1';
  }, [fields]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const parsed = schema.safeParse(values);
    if (!parsed.success) {
      const next: Record<string, string> = {};
      parsed.error.issues.forEach((issue) => {
        const key = issue.path.join('.') || '_';
        if (!next[key]) next[key] = issue.message;
      });
      setErrors(next);
      return;
    }
    setSubmitting(true);
    try {
      await onSubmit(parsed.data as Record<string, unknown>);
      onOpenChange(false);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Something went wrong');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={cn('max-h-[92vh]', wide ? 'sm:max-w-3xl' : 'sm:max-w-lg')}>
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
          {description && <DialogDescription>{description}</DialogDescription>}
        </DialogHeader>
        <form onSubmit={handleSubmit} className="space-y-4">
          {formError && (
            <div className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive">
              {formError}
            </div>
          )}
          <div className={cn('grid gap-4', gridCols)}>
            {fields.map((field) => (
              <div key={field.name} className={cn(field.colSpan === 2 && 'sm:col-span-2')}>
                {field.type === 'switch' ? (
                  <div className="flex items-center justify-between rounded-md border px-3 py-2.5">
                    <div>
                      <Label htmlFor={field.name}>{field.label}</Label>
                      {field.hint && <p className="text-xs text-muted-foreground">{field.hint}</p>}
                    </div>
                    <Switch
                      id={field.name}
                      checked={Boolean(values[field.name])}
                      onCheckedChange={(v) => setValue(field.name, v)}
                    />
                  </div>
                ) : field.type === 'checkbox' ? (
                  <div className="flex items-start gap-2 rounded-md border px-3 py-2.5">
                    <Checkbox
                      id={field.name}
                      checked={Boolean(values[field.name])}
                      onCheckedChange={(v) => setValue(field.name, v === true)}
                    />
                    <div>
                      <Label htmlFor={field.name}>{field.label}</Label>
                      {field.hint && <p className="text-xs text-muted-foreground">{field.hint}</p>}
                    </div>
                  </div>
                ) : (
                  <>
                    <Label htmlFor={field.name}>
                      {field.label}
                      {field.required && <span className="ml-0.5 text-destructive">*</span>}
                    </Label>
                    {field.type === 'select' ? (
                      <Select
                        value={String(values[field.name] ?? '')}
                        onValueChange={(v) => setValue(field.name, v)}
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
                      <Textarea
                        id={field.name}
                        value={String(values[field.name] ?? '')}
                        placeholder={field.placeholder}
                        onChange={(e) => setValue(field.name, e.target.value)}
                      />
                    ) : (
                      <Input
                        id={field.name}
                        type={field.type}
                        value={String(values[field.name] ?? '')}
                        placeholder={field.placeholder}
                        min={field.min}
                        max={field.max}
                        step={field.step}
                        onChange={(e) =>
                          setValue(field.name, field.type === 'number' ? e.target.value : e.target.value)
                        }
                      />
                    )}
                    {field.hint && !errors[field.name] && (
                      <p className="text-xs text-muted-foreground">{field.hint}</p>
                    )}
                  </>
                )}
                {errors[field.name] && (
                  <p className="mt-1 text-xs font-medium text-destructive">{errors[field.name]}</p>
                )}
              </div>
            ))}
          </div>
          {extra}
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
