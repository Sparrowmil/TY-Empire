import { saveAddressAction } from "@/app/account/actions";
import { NIGERIAN_STATES } from "@/lib/constants";

type AddressRow = {
  id: string;
  label: string | null;
  recipient_name: string;
  phone: string;
  street_line_1: string;
  street_line_2: string | null;
  landmark: string | null;
  city: string;
  lga: string | null;
  state: string;
  postal_code: string | null;
  is_default: boolean;
};

const inputClass =
  "w-full rounded-xl border border-line bg-ivory/40 px-3.5 py-2.5 text-sm text-charcoal focus:border-bronze focus:outline-none";
const labelClass =
  "mb-1.5 block text-[11px] font-semibold tracking-[0.12em] text-charcoal uppercase";

export function AddressForm({ address }: { address?: AddressRow }) {
  return (
    <form action={saveAddressAction} className="space-y-4">
      {address ? <input type="hidden" name="addressId" value={address.id} /> : null}
      <div className="grid gap-4 sm:grid-cols-2">
        <label className="block">
          <span className={labelClass}>Label (optional)</span>
          <input name="label" defaultValue={address?.label ?? ""} placeholder="Home, Office" className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Recipient Name *</span>
          <input name="recipientName" required defaultValue={address?.recipient_name ?? ""} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Phone *</span>
          <input name="phone" required defaultValue={address?.phone ?? ""} placeholder="+2348012345678" className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>City *</span>
          <input name="city" required defaultValue={address?.city ?? ""} className={inputClass} />
        </label>
        <label className="block sm:col-span-2">
          <span className={labelClass}>Street Address *</span>
          <input name="streetLine1" required defaultValue={address?.street_line_1 ?? ""} className={inputClass} />
        </label>
        <label className="block sm:col-span-2">
          <span className={labelClass}>Street Address Line 2</span>
          <input name="streetLine2" defaultValue={address?.street_line_2 ?? ""} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>Landmark</span>
          <input name="landmark" defaultValue={address?.landmark ?? ""} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>LGA</span>
          <input name="lga" defaultValue={address?.lga ?? ""} className={inputClass} />
        </label>
        <label className="block">
          <span className={labelClass}>State *</span>
          <select name="state" required defaultValue={address?.state ?? "Lagos"} className={inputClass}>
            {NIGERIAN_STATES.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </label>
        <label className="block">
          <span className={labelClass}>Postal Code (optional)</span>
          <input name="postalCode" defaultValue={address?.postal_code ?? ""} className={inputClass} />
        </label>
      </div>
      <label className="flex items-center gap-2 text-xs text-charcoal">
        <input type="checkbox" name="isDefault" defaultChecked={address?.is_default ?? false} className="h-4 w-4 accent-espresso" />
        Use as my default delivery address
      </label>
      <button
        type="submit"
        className="inline-flex items-center justify-center rounded-full bg-espresso px-6 py-2.5 text-xs font-semibold text-pure transition-colors hover:bg-charcoal"
      >
        {address ? "Save Changes" : "Save Address"}
      </button>
    </form>
  );
}
