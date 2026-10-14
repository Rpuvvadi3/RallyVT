// Placeholder legal copy for sign up. Not reviewed by a lawyer; replace before launch.

export type LegalDoc = {
  title: string;
  updated: string;
  intro: string;
  sections: { heading: string; body: string }[];
};

export const TERMS_OF_SERVICE: LegalDoc = {
  title: 'Terms of Service',
  updated: 'October 13, 2026',
  intro:
    'Welcome to RallyVT. These Terms of Service ("Terms") govern your use of the RallyVT mobile app and related services ("RallyVT", "we", "us"). By creating an account, you agree to these Terms.',
  sections: [
    {
      heading: '1. Eligibility',
      body: 'RallyVT is available only to current Virginia Tech students, faculty, and staff with an active @vt.edu email address. You must verify your email to create an account. If you leave Virginia Tech, we may deactivate your account.',
    },
    {
      heading: '2. Your Account',
      body: 'You are responsible for keeping your password secure and for all activity under your account. Use your real name and accurate class year. Do not share your account or create an account for someone else. Let us know right away if you believe your account has been compromised.',
    },
    {
      heading: '3. Community Guidelines',
      body: 'RallyVT is built on Ut Prosim (That I May Serve). When you use RallyVT, you agree not to:\n• Harass, threaten, bully, or discriminate against others\n• Post false, misleading, or impersonating content\n• Promote events that are unsafe, illegal, or violate Virginia Tech policy\n• Spam, scrape, or try to disrupt the service\n• Share another person\'s private information without consent',
    },
    {
      heading: '4. Events and Rallies',
      body: 'Event hosts are responsible for the events they create, including accurate details, safety, and compliance with Virginia Tech and local rules. RallyVT does not organize, supervise, or guarantee any event. Attend at your own discretion and look out for one another.',
    },
    {
      heading: '5. Your Content',
      body: 'You own the content you post, such as your profile photo, bio, and event details. By posting, you give RallyVT a non-exclusive, royalty-free license to display that content within the app so the service can work. You can delete your content at any time.',
    },
    {
      heading: '6. Moderation and Termination',
      body: 'We may remove content or suspend accounts that violate these Terms or put the community at risk. You may delete your account at any time from your profile settings.',
    },
    {
      heading: '7. Not Affiliated',
      body: 'RallyVT is a student-built project. It is not an official Virginia Tech service, and Virginia Tech does not endorse or operate it.',
    },
    {
      heading: '8. Disclaimers',
      body: 'RallyVT is provided "as is" without warranties of any kind. To the fullest extent permitted by law, RallyVT is not liable for any indirect, incidental, or consequential damages arising from your use of the app or attendance at any event.',
    },
    {
      heading: '9. Changes to These Terms',
      body: 'We may update these Terms from time to time. If we make significant changes, we will notify you in the app. Continuing to use RallyVT after an update means you accept the new Terms.',
    },
    {
      heading: '10. Contact',
      body: 'Questions about these Terms? Email support@rallyvt.app.',
    },
  ],
};

export const PRIVACY_POLICY: LegalDoc = {
  title: 'Privacy Policy',
  updated: 'October 13, 2026',
  intro:
    'This Privacy Policy explains what information RallyVT collects, how we use it, and the choices you have. We collect only what we need to connect Hokies with campus events.',
  sections: [
    {
      heading: '1. Information You Give Us',
      body: '• Account details: your VT email, first and last name, password (stored only in encrypted, hashed form), and class year\n• Profile details: optional photo, pronouns, major, bio, and interests\n• Activity: events you create, join, save, or are invited to',
    },
    {
      heading: '2. Information Collected Automatically',
      body: '• Location: only if you allow it, to show nearby events and distances. You can turn this off at any time in your device settings.\n• Device and usage data: app version, device type, and crash logs, used to keep the app working.',
    },
    {
      heading: '3. How We Use Your Information',
      body: 'We use your information to verify that you are part of the Virginia Tech community, run your account, show and recommend events, let hosts see who is attending their events, keep RallyVT safe, and improve the app.',
    },
    {
      heading: '4. What Others Can See',
      body: 'Other RallyVT users can see your name, profile photo, class year, and profile details. Event hosts and attendees can see that you are going to an event. Your email address and password are never shown to other users.',
    },
    {
      heading: '5. Sharing',
      body: 'We do not sell your personal information. We share it only with service providers that help us run RallyVT (such as hosting and email delivery), when required by law, or to protect the safety of our users.',
    },
    {
      heading: '6. Data Retention',
      body: 'We keep your information while your account is active. If you delete your account, we delete your profile and personal data within 30 days, except where we must keep it for legal reasons.',
    },
    {
      heading: '7. Security',
      body: 'We use reasonable safeguards, including encrypted connections and hashed passwords, to protect your information. No system is perfectly secure, so please use a strong, unique password.',
    },
    {
      heading: '8. Your Choices',
      body: 'You can view and edit your profile at any time, turn off location access, and delete your account. To request a copy of your data, email us.',
    },
    {
      heading: '9. Changes to This Policy',
      body: 'We may update this Privacy Policy as RallyVT grows. We will let you know in the app about significant changes.',
    },
    {
      heading: '10. Contact',
      body: 'Privacy questions? Email privacy@rallyvt.app.',
    },
  ],
};
