import { Link } from "react-router-dom";
import { ArrowLeft, ShieldCheck } from "lucide-react";

const sections = [
  { title: "1. Who we are", body: "Elite NG is a talent, creator-media and brand-opportunity platform operated under the Elite NG / ResoFlex service. This notice explains how information is handled when you visit the website, create an account, use platform features or contact us." },
  { title: "2. Information we may collect", body: "Depending on the features you use, we may process account details such as your name, email address and authentication identifiers; profile and portfolio information you submit; messages, enquiries, bookings and campaign information; transaction and subscription records supplied by payment providers; and technical information such as device, browser, IP address, log and session data. Do not submit information that a feature does not request or that you are not authorised to share." },
  { title: "3. How we use information", body: "We use information to create and secure accounts, provide platform features, display talent and brand profiles according to your settings, respond to enquiries, administer bookings and campaigns, process and reconcile payments through relevant providers, prevent abuse, maintain service reliability, and meet applicable legal obligations. We do not state that every feature is active for every account." },
  { title: "4. Authentication and service providers", body: "Account authentication is currently supported through Supabase. Information needed to authenticate and maintain your session is processed by that service on our behalf. Payment providers and other vendors may process the limited information needed to provide their services. Their own privacy notices also apply. We do not ask you to send passwords or payment-card details to our support email." },
  { title: "5. Telegram", body: "If Telegram sign-in or another Telegram-connected feature is made available and you choose to use it, Telegram may provide account identifiers and profile information permitted by the authorisation flow. We will use that information to authenticate or provide the feature you requested. Telegram handles its own services under its privacy policy. Telegram sign-in is not represented by this notice as currently active unless it is presented as an available option on the live site." },
  { title: "6. Cookies, local storage and security", body: "The website and its authentication provider may use cookies, local storage or similar technologies to maintain sessions, remember necessary preferences, protect accounts and operate the service. You can manage cookies through your browser, but disabling essential storage may prevent sign-in or other features from working. We use reasonable technical and organisational safeguards, but no internet transmission or storage system can be guaranteed completely secure." },
  { title: "7. Sharing and disclosure", body: "We may share information with service providers acting on our instructions, with other users where you choose to publish a profile or submit information for a booking or campaign, and where disclosure is required to comply with law, protect users or enforce our terms. We do not describe user information as being sold. We do not authorise service providers to use information for unrelated purposes." },
  { title: "8. International processing", body: "Our hosting, authentication and service providers may process information in countries other than the country where you live. Where applicable, we take steps intended to ensure that such processing is subject to appropriate safeguards and applicable data-protection requirements." },
  { title: "9. Retention", body: "We retain information for as long as reasonably necessary to provide the service, maintain account and transaction records, resolve disputes, enforce agreements and meet legal obligations. Retention periods vary by information type and purpose. When information is no longer required, we take steps to delete or de-identify it, subject to lawful retention requirements and technical backups." },
  { title: "10. Your choices and rights", body: "Subject to applicable law, you may request access to, correction of or deletion of personal information, object to or request restriction of certain processing, and withdraw consent where processing relies on consent. You may also close or stop using your account. Some information may need to be retained where the law requires it or where it is necessary to resolve a transaction or dispute. We may need to verify your identity before acting on a request." },
  { title: "11. Children", body: "The platform is not intended for children to use without the involvement and authorisation of a parent or legal guardian where required by law. If you believe a child has provided personal information inappropriately, contact us so we can review the matter." },
  { title: "12. Changes to this notice", body: "We may update this notice when our services, processing practices or legal requirements change. The revised notice will be posted on this page with an updated effective date. Material changes will be highlighted where reasonably practicable." },
];

export default function Privacy() {
  return (
    <main className="min-h-screen bg-[#08080b] text-[#f7f4ed]">
      <div className="mx-auto w-full max-w-4xl px-5 py-10 sm:px-8 sm:py-16">
        <Link to="/" className="inline-flex items-center gap-2 text-sm text-white/65 transition hover:text-[#e8c578]">
          <ArrowLeft size={16} /> Back to Elite NG
        </Link>
        <header className="mt-10 border-b border-[#e8c578]/25 pb-8">
          <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[.22em] text-[#e8c578]">
            <ShieldCheck size={15} /> Elite NG · Privacy
          </div>
          <h1 className="mt-4 text-4xl font-semibold tracking-tight sm:text-5xl">Privacy Policy</h1>
          <p className="mt-4 max-w-2xl text-base leading-7 text-white/65">How Elite NG handles information when you use our website and services.</p>
          <p className="mt-4 text-xs uppercase tracking-wider text-white/45">Effective date: 13 December 2026 · Last updated: 13 December 2026</p>
        </header>
        <div className="divide-y divide-white/10">
          {sections.map((section) => (
            <section key={section.title} className="py-7">
              <h2 className="text-lg font-semibold text-[#e8c578]">{section.title}</h2>
              <p className="mt-3 text-sm leading-7 text-white/70">{section.body}</p>
            </section>
          ))}
        </div>
        <section className="mt-4 rounded-2xl border border-[#e8c578]/25 bg-white/[.035] p-6">
          <h2 className="text-lg font-semibold">Privacy questions or requests</h2>
          <p className="mt-2 text-sm leading-7 text-white/70">Contact our support team at <a className="text-[#e8c578] underline underline-offset-4" href="mailto:support@resofit.fit">support@resofit.fit</a>. Use the subject “Elite NG Privacy Request”. Please do not include your password, full payment-card details or other unnecessary sensitive information.</p>
        </section>
        <footer className="mt-12 border-t border-white/10 pt-6 text-xs text-white/40">© {new Date().getFullYear()} Elite NG. All rights reserved.</footer>
      </div>
    </main>
  );
}
