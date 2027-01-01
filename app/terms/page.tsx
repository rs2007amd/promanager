import Link from "next/link";
import { Detail, LegalPage, Section, legalMetadata } from "@/components/legal";
import { INACTIVE_DAYS, WARNING_DAYS } from "@/lib/inactivity";
import { FREE_UNITS, TRIAL_DAYS } from "@/lib/plan-rules";

export const metadata = legalMetadata("Terms of Service");

// Describes what the app does. When that changes, change this and LEGAL_UPDATED.
export default function TermsPage() {
  return (
    <LegalPage title="Terms of Service">
      <Section title="1. Who these terms are between">
        <p>
          PropManager is an online tool for managing rental properties, run by <Detail name="business" /> (&quot;we&quot;,
          &quot;us&quot;). These terms are between us and the property management company that signs up (&quot;the
          company&quot;, &quot;you&quot;). Whoever signs up confirms that they may agree to these terms for the company.
        </p>
        <p>
          The company is responsible for how its managers use PropManager. Tenants use it because their property manager
          gave them an account. For them, the sections on accounts and acceptable use apply. Contractors use it through a link
          to a job, without an account. For them, the section on acceptable use applies.
        </p>
      </Section>

      <Section title="2. What PropManager is, and isn't">
        <p>
          PropManager keeps records of properties, units, tenants, leases, rent, maintenance requests and contractors, and
          sends emails such as reminders and news about repair visits. We are not a landlord, property manager, real estate broker, or law firm, and we are not a
          party to any lease. Agreements and disputes about a home are between the company and its tenants.
        </p>
        <p>
          <strong>Contractors.</strong> The company chooses, hires and pays its own contractors. We don&apos;t employ, check
          or recommend them, and aren&apos;t a party to their agreements or responsible for their work. &quot;Find
          nearby&quot; opens a search in Google Maps. Those are public listings that we haven&apos;t vetted. The company
          should check licensing and insurance before hiring. Insurance dates in PropManager are what the company typed in.
        </p>
        <p>
          Paying rent online isn&apos;t available for every company. Without it, the company collects rent outside
          PropManager and marks it as paid.
        </p>
      </Section>

      <Section title="3. Accounts">
        <ul>
          <li>Give correct information, and keep your password and sign-in devices to yourself.</li>
          <li>Managers must use two-step login. Tenants can turn it on.</li>
          <li>The company&apos;s owner can invite and remove managers, and should remove people who leave. We can do this for the company as well.</li>
          <li>
            Accounts nobody uses may be turned off: a manager&apos;s after {INACTIVE_DAYS.MANAGER} days, and a
            tenant&apos;s after {INACTIVE_DAYS.TENANT} days if they have no active or upcoming lease and no unpaid charges.
            We email a warning at least {WARNING_DAYS} days before. Turning an account off doesn&apos;t delete its records, and we can turn it on again.
          </li>
          <li>
            Tell us at <Detail name="email" /> if you think someone else has used your account.
          </li>
        </ul>
      </Section>

      <Section title="4. Tenants' and contractors' data">
        <p>
          The company decides what information about its tenants and contractors it puts into PropManager and why, and is responsible for
          that information. This includes having the right to collect and share it, telling them what the law requires, keeping it
          correct, and answering their requests about it.
        </p>
        <p>
          When a manager gives a job to a contractor who has an email address in PropManager, the contractor gets a link that
          shows the request with its photo, the address, and the tenant&apos;s first name and phone number. The company
          should only send it to people who may have that information.
        </p>
        <p>
          We process it on the company&apos;s behalf, to provide, secure and support PropManager, as described in the{" "}
          <Link href="/privacy" className="link">
            Privacy Policy
          </Link>
          . The company&apos;s data stays the company&apos;s.
        </p>
      </Section>

      <Section title="5. Free trial and Free plan">
        <ul>
          <li>A new company gets a free trial of {TRIAL_DAYS} days, with no limit on units and no card needed. It has every feature, except that paying rent online isn&apos;t available for every company (see section 2).</li>
          <li>We email the owner before the trial ends. A trial doesn&apos;t turn into a paid subscription by itself.</li>
          <li>After the trial, a company with {FREE_UNITS} units or fewer moves to the Free plan, which has the same features for up to {FREE_UNITS} units.</li>
          <li>A company with more units becomes read-only (see section 7), unless it subscribes.</li>
          <li>Archived units don&apos;t count.</li>
        </ul>
      </Section>

      <Section title="6. Paid plan">
        <ul>
          <li>
            <strong>Price.</strong> The Paid plan is charged per unit per month. The first {FREE_UNITS} units are free. The
            price for each unit after that is shown on the Billing page before you subscribe.
          </li>
          <li>
            <strong>Changes in units.</strong> The price follows your number of units automatically. Units you add or remove
            during a month are charged or credited for the rest of that month on your next invoice.
          </li>
          <li>
            <strong>Renewal.</strong> The subscription renews every month, and your payment method is charged automatically, until you
            cancel. If you subscribe during your trial, you aren&apos;t charged before the trial ends.
          </li>
          <li>
            <strong>Cancelling.</strong> The owner can cancel at any time on the Billing page, under Manage billing. The
            Paid plan then continues until the end of the period already paid for (or of the trial) and doesn&apos;t renew.
          </li>
          <li>
            <strong>No refunds for partial months.</strong> If you cancel during a month, we don&apos;t refund the rest of
            it, unless the law requires it. Credits for removed units are used on later invoices and aren&apos;t paid out.
          </li>
          <li>
            <strong>Failed payments.</strong> If a payment fails, it may be tried again. If it keeps failing, the
            subscription ends.
          </li>
          <li>
            <strong>Payment service.</strong> Stripe handles payments. We never receive your full card or bank account number.
          </li>
          <li>
            <strong>Price changes.</strong> We will email the owner before a new price applies to an existing subscription,
            in time to cancel first.
          </li>
        </ul>
      </Section>

      <Section title="7. Read-only mode">
        <p>
          When a trial or subscription ends and the company has more than {FREE_UNITS} units, the company becomes read-only.
          Nothing is deleted.
        </p>
        <ul>
          <li>
            Managers can still see everything they have access to, mark rent as paid, cancel unpaid one-off charges, end leases, reset a tenant&apos;s password, remove managers,
            archive units, and delete tenants, units and properties without a history. Monthly rent charges and reminders go on. Repairs keep working in full: managers can handle maintenance requests, plan visits,
            and add, change and remove contractors.
          </li>
          <li>
            They can&apos;t add or edit properties, units, tenants or leases, add charges to a lease, restore archived units, share properties with
            other managers, or invite managers.
          </li>
          <li>
            Tenants can still use their accounts as before, including paying online where that is available. Contractors&apos;
            links keep working too.
          </li>
          <li>It ends when the owner subscribes, or when the company is down to {FREE_UNITS} units.</li>
        </ul>
      </Section>

      <Section title="8. Acceptable use">
        <p>You may not use PropManager to:</p>
        <ul>
          <li>break the law, including laws on housing, discrimination, privacy and debt collection;</li>
          <li>store information you have no right to, or that PropManager has no field for, such as Social Security numbers, card numbers or medical details;</li>
          <li>harass, deceive or impersonate anyone, or upload harmful or illegal files;</li>
          <li>get into accounts or data that aren&apos;t yours, get around limits or security, or test them without our written permission;</li>
          <li>overload PropManager, copy data from it by automated means, or resell it without our written permission.</li>
        </ul>
        <p>
          We may disable an account or company that breaks these terms or puts others at risk. When we reasonably can, we
          will contact the owner first.
        </p>
      </Section>

      <Section title="9. Ending, and your data">
        <p>
          You can stop using PropManager at any time. Cancelling a subscription doesn&apos;t delete your company or its data.
          The{" "}
          <Link href="/privacy" className="link">
            Privacy Policy
          </Link>{" "}
          explains how long we keep data and how to get a copy or have it deleted.
        </p>
      </Section>

      <Section title="10. No warranty">
        <p>
          We work to keep PropManager running and correct, but provide it &quot;as is&quot; and &quot;as available&quot;. To
          the extent the law allows, we make no warranties, express or implied, including that it will be uninterrupted or
          free of errors, or fit for a particular purpose. Reminders and automatic charges are a help. The company remains
          responsible for checking its records and meeting its deadlines, and shouldn&apos;t rely on an email alone
          for an urgent repair.
        </p>
      </Section>

      <Section title="11. Limitation of liability">
        <p>To the extent the law allows:</p>
        <ul>
          <li>we aren&apos;t liable for indirect, incidental, special or consequential damages, or for lost profits, rent, revenue or data;</li>
          <li>our total liability for all claims about PropManager is limited to what the company paid us for it in the 12 months before the claim arose.</li>
        </ul>
        <p>Nothing in these terms limits liability that the law doesn&apos;t allow to be limited.</p>
      </Section>

      <Section title="12. Changes and governing law">
        <p>
          We may change these terms. The date at the top shows the latest version. We will email company owners before an
          important change takes effect.
        </p>
        <p>
          The laws of the State of <Detail name="state" /> apply to these terms, without its rules on conflicts of law.
        </p>
      </Section>

      <Section title="13. Contact">
        <p>
          <Detail name="business" />, <Detail name="address" />. Email: <Detail name="email" />.
        </p>
      </Section>
    </LegalPage>
  );
}
