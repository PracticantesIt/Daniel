export function PayrollField({ label = 'Nómina', value, required, onChange }: {
  label?: string;
  value: string;
  required: boolean;
  onChange?: (value: string) => void;
}) {
  return <label className="field">
    <span>{label}{required && onChange && <span aria-hidden="true"> *</span>}</span>
    <input className="form-input" inputMode="numeric" pattern="[0-9]{1,24}" maxLength={24}
      value={value} required={required} readOnly={!onChange} onChange={(event) => onChange?.(event.target.value)} />
  </label>;
}
