import Link from "next/link";
import { Detail, LegalPage, Section, legalMetadata } from "@/components/legal";
import { SIGNUP_HOURS } from "@/lib/signup";
import { DAYS_AFTER_VISIT, DAYS_WITHOUT_VISIT } from "@/lib/visits";

export const metadata = legalMetadata("Privacy Policy");

const services = [
  { name: "Stripe", does: "Payments: subscriptions, and rent where paying online is available", gets: "Card and payment details, entered on Stripe's own pages. For subscriptions, the company's name, the owner's email and the number of units. For rent and other charges, the tenant's email, the amount, the month or the charge's description, property name and unit number." },
  { name: "Resend", does: "Sends our emails", gets: "The recipient's email address and the content of the email" },
  { name: "Vercel", does: "Runs the website and stores maintenance photos", gets: "Everything sent to or from PropManager passes through it, including IP addresses" },
  { name: "Neon", does: "Hosts the database", gets: "All records in PropManager, except photos and card details" },
  { name: "Cloudflare Turnstile", does: "Tells people from bots on sign-in and sign-up forms", gets: "Technical information about the visitor's browser and connection, including the IP address" },
  { name: "Google Maps", does: "Shows contractors near a property, only when a manager clicks \"Find nearby\"", gets: "The trade and the property's address, from the manager's browser, which also shows Google its IP address. No tenant's name or request." },
];

// Describes what the app does. When that changes, or another service gets
// data, change this and LEGAL_UPDATED.
export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy Policy">
      <Section title="1. Who is responsible for what">
        <p>
          PropManager is run by <Detail name="business" /> (&quot;we&quot;, &quot;us&quot;). Property management companies use
          it to manage their properties, tenants and repairs.
        </p>
        <ul>
          <li>
            <strong>Tenants&apos; and contractors&apos; data, and rental and repair records:</strong> the property management company is responsible. We process
            this data on its behalf. If you are a tenant or contractor with a question or request about your data,
            contact the property manager first.
          </li>
          <li>
            <strong>Data about the companies that use PropManager, and their managers&apos; accounts and billing:</strong> we
            are responsible.
          </li>
        </ul>
      </Section>

      <Section title="2. What we collect">
        <ul>
          <li><strong>Accounts:</strong> name, email address, role, company, when the account was last used, and sign-in settings. For tenants, also a phone number if one is given.</li>
          <li><strong>Company contact:</strong> an email address for tenants&apos; questions, if the company gives one. The emails we send to its tenants show it.</li>
          <li><strong>Rental records:</strong> properties and their addresses, units, leases with their dates, rent and security deposit, and charges with their status and payment method. For charges other than rent, also a description, and who added or cancelled them.</li>
          <li><strong>Maintenance requests:</strong> the title, description and photo a tenant sends, and the status.</li>
          <li><strong>Contractors:</strong> the name, trade and phone number a manager enters, and if they add them, an email address, license number, the date insurance expires, and notes.</li>
          <li><strong>Payment history:</strong> payments, failed bank payments and refunds on a lease, with the name of a manager who recorded a payment.</li>
          <li><strong>Repair work:</strong> who handles a request, the time of the visit, whether the contractor confirmed it, the notes and photos a contractor adds, when the job was done, what it cost, and a history of these steps with the name of whoever did them.</li>
          <li><strong>Billing:</strong> the company&apos;s plan, trial dates, subscription status and Stripe reference numbers. Not card numbers.</li>
          <li><strong>History:</strong> changes to accounts, companies and plans, with the email address of whoever made them.</li>
          <li><strong>Technical data:</strong> IP addresses, which we use to limit repeated sign-in and sign-up attempts. In our database we keep only a scrambled (hashed) form of them.</li>
        </ul>
        <p>This comes from you, from your property manager, or from using PropManager. For contractors, it comes from the property
          manager who added them, and from what they do on the job page.</p>
        <p>
          A property manager can add a tenant by inviting them by email. We then keep the email address, and the name and
          phone number if the manager gave them, from before the tenant has an account. Until the tenant accepts, or the
          invitation is cancelled, we also send that address news about their rent and charges. A cancelled invitation
          stays on record with the tenant until the tenant is deleted.
        </p>
      </Section>

      <Section title="3. What we use it for">
        <p>
          We use this data to provide PropManager, send the emails it needs (such as sign-in links, rent reminders, news about charges and payments,
          account notices, and news about repair visits to tenants, contractors and managers), charge for subscriptions, keep accounts secure, give support, and meet legal obligations. We
          don&apos;t sell personal data or use it for advertising.
        </p>
      </Section>

      <Section title="4. Cookies">
        <p>
          We use cookies to sign you in, keep you signed in, and protect the sign-in form. We don&apos;t use advertising or
          analytics cookies. Cloudflare Turnstile and Stripe&apos;s payment pages may set their own to prevent abuse and fraud.
        </p>
      </Section>

      <Section title="5. Who gets the data">
        <p>
          Within a company, managers see the records of the properties they have access to, and tenants see their own. Our
          administrator pages show accounts, companies and property names, not leases or payments. They don&apos;t show contractors or repair
          work either. The people who run PropManager can reach the database when that is needed to maintain it or give support.
        </p>
        <p>When a request is given to a contractor:</p>
        <ul>
          <li>
            <strong>The contractor</strong> gets a link by email, if the property manager has their email address. It opens a
            page with the request, its photo, the address and unit, the time of the visit, and the tenant&apos;s first name
            and phone number. It doesn&apos;t show the tenant&apos;s last name or email address, or anything about the lease
            or rent. Anyone who has the link can open the page, so it shouldn&apos;t be passed on.
          </li>
          <li>
            <strong>The tenant</strong> sees the time of the visit and the contractor&apos;s name, and gets them by email. The
            contractor&apos;s notes and photos, and the cost, aren&apos;t shown to the tenant.
          </li>
          <li>
            <strong>The company&apos;s managers</strong> share one list of contractors. Repair work is seen by managers who
            have access to the property.
          </li>
          <li>
            <strong>If a visit is cancelled</strong> or the job goes to someone else, the earlier contractor gets an email
            with only the company&apos;s name, the address and the time.
          </li>
        </ul>
        <p>We use these services, which get the data they need for their part:</p>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">Service</th>
                <th scope="col">What it does</th>
                <th scope="col">What it gets</th>
              </tr>
            </thead>
            <tbody>
              {services.map((s) => (
                <tr key={s.name}>
                  <td className="font-medium">{s.name}</td>
                  <td>{s.does}</td>
                  <td>{s.gets}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <p>We may also share data when the law requires it, or to protect someone&apos;s rights or safety.</p>
      </Section>

      <Section title="6. How long we keep it">
        <ul>
          <li>We keep a company&apos;s data while it uses PropManager.</li>
          <li>
            <strong>After a trial or subscription ends,</strong> nothing is deleted automatically. The data stays available
            to the company, on the Free plan or in read-only mode, until the company asks us to delete it.
          </li>
          <li>Accounts that are turned off are kept with their records.</li>
          <li>
            A contractor who is removed no longer appears in the company&apos;s list, but their details stay in the database,
            and their name stays with the jobs they did.
          </li>
          <li>
            A contractor&apos;s link works until the job is done, and at most {DAYS_AFTER_VISIT} days after the visit, or{" "}
            {DAYS_WITHOUT_VISIT} days if no visit is planned. It ends earlier when a newer link is sent or the job goes to
            someone else.
          </li>
          <li>A cancelled charge is removed from the tenant&apos;s payments, but stays in the lease&apos;s history.</li>
          <li>Sign-up links expire after {SIGNUP_HOURS} hours. Unused sign-ups and expired sign-in counters are cleared by a daily job.</li>
          <li>The history of account changes keeps the email addresses in it, also after an account is deleted.</li>
          <li>Stripe and our other services keep their own records for as long as their policies and the law require.</li>
        </ul>
      </Section>

      <Section title="7. Getting a copy, or having data deleted">
        <ul>
          <li>
            <strong>Copy:</strong> PropManager has no export button yet. The company&apos;s owner can ask for a copy of its
            data by emailing <Detail name="email" />.
          </li>
          <li>
            <strong>Deleting single records:</strong> managers can delete tenants, units and properties that have no lease
            or maintenance history. Units with a history can be archived instead. Managers can also remove
            contractors from the list, and photos added by contractors. A removed photo is hidden, not deleted: the
            company&apos;s owner can still see it.
          </li>
          <li>
            <strong>Deleting everything:</strong> the owner can ask us to delete the company and its data by emailing{" "}
            <Detail name="email" />. Ask for a copy first, because this can&apos;t be undone. An active subscription must be
            cancelled as well.
          </li>
          <li>
            <strong>Tenants and contractors:</strong> ask the property manager. We can delete a removed contractor&apos;s details
            when the company asks us to. If you ask us, we will pass your request on to them.
          </li>
        </ul>
        <p>
          We check who is asking before we act. We may have to keep some data where the law requires it, and deleted data can
          remain in backups until those expire. Depending on where you live, you may have more rights over your data.
        </p>
      </Section>

      <Section title="8. Security">
        <ul>
          <li>Data travels between your browser and PropManager over an encrypted connection (HTTPS).</li>
          <li>Managers must use two-step login. Tenants can turn it on.</li>
          <li>Passwords are stored only as hashes, which can&apos;t be turned back into the password.</li>
          <li>With a passkey, your fingerprint, face or PIN never leaves your device.</li>
          <li>New maintenance photos are stored privately, and shown only after checking who asks. For a contractor, that check is their link.</li>
          <li>Location data is removed from photos that contractors add. Photos from tenants are kept as they were sent, which can include where they were taken.</li>
          <li>Contractors&apos; links contain a long random code. We store only a hash of it.</li>
        </ul>
        <p>
          No system is completely secure. If we learn of a breach that affects a company&apos;s data, we will email the
          company&apos;s owner without undue delay with what we know, so the company can inform its tenants where needed. We
          will also give any other notice the law requires.
        </p>
      </Section>

      <Section title="9. Changes and contact">
        <p>
          The date at the top shows the latest version. We will email company owners before an important change takes effect.
          See also our{" "}
          <Link href="/terms" className="link">
            Terms of Service
          </Link>
          .
        </p>
        <p>
          <Detail name="business" />, <Detail name="address" />. Email: <Detail name="email" />.
        </p>
      </Section>
    </LegalPage>
  );
}
