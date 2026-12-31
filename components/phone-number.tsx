import { formatPhone, parsePhone } from "@/lib/phone";
import { Badge } from "./status-badge";

// A number to tap and call. Something saved before numbers were checked is shown
// as it is, without a link; `flag` points it out to those who can fix it.
export function PhoneNumber({ value, flag = false }: { value: string; flag?: boolean }) {
  const phone = parsePhone(value);
  if (phone) {
    return (
      <a href={`tel:${phone}`} className="link whitespace-nowrap">
        {formatPhone(phone)}
      </a>
    );
  }
  return (
    <>
      {value} {flag && <Badge tone="warning">Fix number</Badge>}
    </>
  );
}
