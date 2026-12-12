class EmailChannel {
  constructor(emailService) {
    this.emailService = emailService;
    this.name = 'email';
  }
  // content: { to, subject, html } as produced by templates.renderEmail.
  // `body` is still accepted for older callers.
  async send({ to, subject, html, body, attachments }) {
    if (attachments && attachments.length) {
      await this.emailService.sendEmail(subject, html ?? body, to, attachments);
    } else {
      await this.emailService.sendEmail(subject, html ?? body, to);
    }
    return { ok: true };
  }
}
module.exports = EmailChannel;
