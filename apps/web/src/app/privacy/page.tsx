import Link from "next/link";
import { LegalPage } from "@/components/LegalPage";
import { LEGAL } from "@/config/legal";

export const metadata = { title: "Privacy policy · Money for Nothing" };

export default function PrivacyPage() {
  return (
    <LegalPage title="Privacy policy">
      <p>
        This policy explains what personal information {LEGAL.operator} collects through Money for Nothing, why, who
        we share it with, and the choices you have. We follow Canada&apos;s Personal Information Protection and
        Electronic Documents Act (PIPEDA) and, where it applies, British Columbia&apos;s Personal Information Protection
        Act.
      </p>

      <h2>What we collect</h2>
      <ul>
        <li>
          <strong>Account:</strong> your email address, and when you signed up and last signed in. Our sign-in provider
          also records the IP address and browser of each sign-in, for security.
        </li>
        <li>
          <strong>Eligibility:</strong> the province or territory you declare, and when you confirmed your age and
          accepted the rules.
        </li>
        <li>
          <strong>Play:</strong> every run you start: game, time, price, the inputs you made and when (the
          &ldquo;input log&rdquo;), the verified score, and why a run was rejected if it was.
        </li>
        <li>
          <strong>Wallet:</strong> every token movement on your account (welcome tokens, plays, prizes, deposits), your
          deposit limit, and for each deposit the amount, method, status and the payment provider&apos;s reference. We
          never receive your card number; the payment provider handles it on its own page.
        </li>
        <li>
          <strong>Technical:</strong> our hosting provider keeps short-lived server logs (IP address, page requested,
          time) to run and secure the service.
        </li>
      </ul>

      <h2>Why we use it</h2>
      <ul>
        <li>To run your account, sign you in, and keep your balance and history.</li>
        <li>To check eligibility (age, province) and enforce deposit limits.</li>
        <li>To verify scores by replaying your inputs, and to detect cheating, multiple accounts and fraud.</li>
        <li>To pay out pots and handle payment disputes.</li>
        <li>To keep records the law requires, and to respond to legal requests.</li>
      </ul>
      <p>We don&apos;t sell your information, show ads, or use analytics or advertising trackers.</p>

      <h2>What other players see</h2>
      <p>
        Leaderboards and past winners show an automatic player name (like &ldquo;player-1a2b3c&rdquo;), your score and
        when you set it. They never show your email.
      </p>

      <h2>Who we share it with</h2>
      <p>Only service providers that run parts of the service for us, under contracts that protect your information:</p>
      <ul>
        <li>Supabase: database and sign-in (data stored in {LEGAL.dataRegion}).</li>
        <li>Vercel: website hosting (United States).</li>
        <li>Stripe: card payments, in test mode (Canada and the United States).</li>
        <li>Our email provider, to send sign-in links.</li>
      </ul>
      <p>
        Some of these providers store information outside Canada, where it may be accessed under local law. We also
        disclose information when the law requires it.
      </p>

      <h2>Cookies</h2>
      <p>
        We use only the cookies needed to keep you signed in. There are no analytics or advertising cookies, so there is
        nothing to opt out of.
      </p>

      <h2>How long we keep it</h2>
      <ul>
        <li>While your account is open, we keep everything above.</li>
        <li>
          When you close your account we delete your email and sign-in details straight away and clear your province
          and confirmations. We keep your ledger, play and deposit records, linked to an anonymous account number, for{" "}
          {LEGAL.recordsRetention}, because financial and contest records must be kept and so disputes and fraud can
          still be checked.
        </li>
        <li>Server logs are kept for a short time by our hosting provider and then deleted.</li>
      </ul>

      <h2>Your choices and rights</h2>
      <ul>
        <li>
          <strong>Access:</strong> download everything we hold about your account from{" "}
          <Link href="/account">your account page</Link>.
        </li>
        <li>
          <strong>Correction:</strong> email {LEGAL.privacyEmail} if something is wrong.
        </li>
        <li>
          <strong>Deletion:</strong> close your account from <Link href="/account">your account page</Link>.
        </li>
        <li>
          <strong>Questions or complaints:</strong> email {LEGAL.privacyEmail}. If we can&apos;t resolve it, you can
          complain to the Office of the Privacy Commissioner of Canada or, in BC, the Office of the Information and
          Privacy Commissioner for British Columbia.
        </li>
      </ul>

      <h2>Security</h2>
      <p>
        Data is encrypted in transit. Your balance changes only through database functions that check every movement, other players
        can&apos;t read your records, and staff access is limited to what&apos;s needed to run the service.
      </p>

      <h2>Changes</h2>
      <p>If we change this policy in a way that matters, we will tell you on the site or by email first.</p>

      <h2>Contact</h2>
      <p>
        Privacy contact: {LEGAL.operator}, {LEGAL.operatorAddress}. Email: {LEGAL.privacyEmail}.
      </p>
    </LegalPage>
  );
}
