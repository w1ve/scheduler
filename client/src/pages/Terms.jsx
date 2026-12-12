import LegalLayout from './LegalLayout.jsx';
import { Link } from '../router.jsx';
import { GITHUB_URL, LICENSE_URL, SITE_NAME } from '../config.js';

export default function Terms() {
  return (
    <LegalLayout titleKey="legal.terms_title">
      <p>
        These terms apply to your use of {SITE_NAME} (the &ldquo;service&rdquo;), provided by Downeast
        Skunkworks (Gerry Hull, W1VE). By creating a scheduler or signing in to one you agree to them.
      </p>

      <h2>A free service, provided as is</h2>
      <p>
        The service is free. It is provided &ldquo;as is&rdquo; and &ldquo;as available&rdquo;, without
        warranty of any kind, express or implied, including any warranty of merchantability, fitness for
        a particular purpose, accuracy or availability. We do not promise that it will be uninterrupted,
        secure or free of errors.
      </p>

      <h2>No liability</h2>
      <p>
        To the fullest extent the law allows, we are not liable for any loss or damage of any kind that
        arises from the service or from not being able to use it. This includes, without limitation,
        missed or double bookings, wrong schedule or station status information, lost or corrupted data,
        undelivered or delayed email, lost operating time, and any equipment or station problem. Radio
        stations remain the responsibility of their owners and operators. Do not rely on the service for
        anything where a failure could cause harm.
      </p>

      <h2>Changes and discontinuation</h2>
      <p>
        We may change the service or these terms, or suspend or discontinue the service, at any time,
        with or without notice. Please keep your own copy of anything important.
      </p>

      <h2>Our right to delete any scheduler</h2>
      <p>
        The operator of the service, Gerry Hull, W1VE (Downeast Skunkworks), may suspend or permanently
        delete any scheduler on {SITE_NAME}, together with all of its data (club details, logo, people,
        radios, bookings and settings), at any time, for any reason or for no reason, at the operator&rsquo;s
        sole discretion, with or without notice. This includes, but is not limited to, schedulers that
        break these terms, appear abandoned, misrepresent a club or callsign, or cause cost or trouble
        for the service. No explanation is owed. Deleted data cannot be recovered, and we are not liable
        for any loss that results from a deletion.
      </p>

      <h2>Acceptable use</h2>
      <ul>
        <li>Use the service only for scheduling amateur radio stations and in line with the law and the rules of your licence.</li>
        <li>Do not enter offensive, abusive, hateful or unlawful content, including in names, descriptions, station configuration notes and the station information page.</li>
        <li>Only add people who expect to be added, and only with their real email address.</li>
        <li>Do not try to disrupt the service, probe its security, overload it, or access another club&rsquo;s data.</li>
      </ul>
      <p>
        We may remove content that breaks these rules, and may delete any scheduler as described
        above.
      </p>

      <h2>Your content and your data</h2>
      <p>
        You keep ownership of what you enter. You give us permission to store and display it as needed
        to run the service. What we store and why is described in the{' '}
        <Link href="/privacy">Privacy Policy</Link>. The super administrator of a club can delete the
        scheduler at any time, and doing so removes the club&rsquo;s data.
      </p>

      <h2>Open source</h2>
      <p>
        The software is open source under the{' '}
        <a href={LICENSE_URL} target="_blank" rel="noopener noreferrer">
          MIT License
        </a>
        . These terms cover the hosted service. The licence covers the code.
      </p>

      <h2>Governing law and contact</h2>
      <p>
        These terms are governed by the laws of the United States and the State of Maine. To contact us,
        use the{' '}
        <a href={GITHUB_URL} target="_blank" rel="noopener noreferrer">
          GitHub project
        </a>
        .
      </p>
    </LegalLayout>
  );
}
