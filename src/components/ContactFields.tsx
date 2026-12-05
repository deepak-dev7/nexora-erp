import { Field, field } from './ui';

export type Contact = { name: string; phone: string; email: string; address: string; contact?: string };
export function contactValues(form: FormData) {
  return { name: field(form, 'name'), phone: field(form, 'phone'), email: field(form, 'email'), address: field(form, 'address') };
}

export function ContactFields({ item, supplier = false }: { item?: Contact; supplier?: boolean }) {
  return <div className="form-grid">
    <Field label={supplier ? 'Company name' : 'Full name'} wide><input autoFocus name="name" defaultValue={item?.name} maxLength={120} required /></Field>
    {supplier && <Field label="Contact person" wide><input name="contact" defaultValue={item?.contact} maxLength={120} /></Field>}
    <Field label="Phone"><input name="phone" type="tel" defaultValue={item?.phone} maxLength={120} /></Field>
    <Field label="Email"><input name="email" type="email" defaultValue={item?.email} maxLength={160} /></Field>
    <Field label="Address" wide><textarea name="address" rows={3} maxLength={600} defaultValue={item?.address} /></Field>
  </div>;
}
