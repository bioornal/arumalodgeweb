import { Resend } from "resend";

export type EmailAttachment = {
  filename: string;
  /** Contenido codificado en base64. */
  content: string;
  contentType?: string;
};

export type SendEmailInput = {
  to: string;
  subject: string;
  html: string;
  text: string;
  attachments?: EmailAttachment[];
};

const DEFAULT_FROM = "Aruma Lodge <onboarding@resend.dev>";

/**
 * Unico punto del codigo que habla con Resend.
 *
 * Contrato: NUNCA lanza. Devuelve true solo si Resend acepto el mensaje.
 * Por eso los call sites no envuelven los envios en try/catch: un email que
 * falla se loguea y se pierde, pero jamas rompe una reserva.
 */
export async function sendEmail(input: SendEmailInput): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY;
  if (!apiKey) {
    console.warn(`[email] RESEND_API_KEY ausente; no se envia "${input.subject}"`);
    return false;
  }

  try {
    const replyTo = process.env.ARUMA_EMAIL_REPLY_TO;
    const { error } = await new Resend(apiKey).emails.send({
      from: process.env.ARUMA_EMAIL_FROM ?? DEFAULT_FROM,
      to: input.to,
      subject: input.subject,
      html: input.html,
      text: input.text,
      ...(replyTo ? { replyTo } : {}),
      ...(input.attachments ? { attachments: input.attachments } : {}),
    });
    if (error) {
      console.error(`[email] Resend rechazo "${input.subject}":`, error);
      return false;
    }
    return true;
  } catch (err) {
    console.error(
      `[email] envio fallo "${input.subject}":`,
      err instanceof Error ? err.message : err,
    );
    return false;
  }
}
