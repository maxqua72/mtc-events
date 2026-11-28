// server/utils/email-templates.ts
// HTML delle email di invito. Ogni dato variabile passa da escapeHtml:
// il nome dell'ASD o del socio non può inserire tag, link o script nell'email.

const HTML_ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', '\'': '&#39;' }

export const escapeHtml = (value: unknown) => String(value ?? '').replace(/[&<>"']/g, c => HTML_ESCAPES[c])

/** Oggetto dell'email: testo su una riga */
const subjectLine = (text: string) => text.replace(/[\r\n]+/g, ' ').trim().slice(0, 200)

const testNote = (originalRecipient?: string) => originalRecipient
  ? `<br>[TEST] Destinatario originale: ${escapeHtml(originalRecipient)}`
  : ''

interface InviteBase {
  name: string
  asdName: string
  /** Codice già formattato per la lettura (ABC-DEF) */
  code: string
  joinLink: string
  /** Solo in sviluppo: destinatario reale, mostrato in fondo all'email */
  originalRecipient?: string
}

export const buildManagerInviteEmail = ({ name, asdName, code, joinLink, originalRecipient }: InviteBase) => ({
  subject: subjectLine(`Accesso Manager: ${asdName}`),
  html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: auto; border: 1px solid #eee; padding: 30px; border-radius: 12px;">
          <div style="text-align: center; margin-bottom: 20px;">
             <h2 style="color: #1a1a1a; margin-bottom: 5px;">Ciao ${escapeHtml(name)}!</h2>
             <p style="color: #666;">Sei stato nominato <b>Manager</b> per l'associazione <b>${escapeHtml(asdName)}</b>.</p>
          </div>

          <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; padding: 20px; border-radius: 8px; text-align: center; margin: 25px 0;">
            <p style="font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: #9ca3af; margin: 0 0 10px 0;">Il tuo Codice di Accesso</p>
            <div style="font-family: monospace; font-size: 28px; font-weight: bold; letter-spacing: 4px; color: #111827;">
              ${escapeHtml(code)}
            </div>
          </div>

          <p style="font-size: 14px; color: #4b5563; line-height: 1.6;">
            Puoi accedere alla tua dashboard cliccando sul pulsante qui sotto e inserendo il codice, oppure scansionando il QR code se presente nella pagina di login.
          </p>

          <div style="text-align: center; margin: 30px 0;">
            <a href="${escapeHtml(joinLink)}" style="background-color: #111827; color: #fbbf24; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; text-transform: uppercase; letter-spacing: 1px;">
              Accedi alla Dashboard
            </a>
          </div>

          <p style="font-size: 11px; color: #9ca3af; text-align: center; margin-top: 40px;">
            Se non hai richiesto tu questo accesso, contatta l'amministratore di sistema.${testNote(originalRecipient)}
          </p>
        </div>
      `
})

export const buildMemberInviteEmail = ({ name, asdName, code, joinLink, qrImageUrl, originalRecipient }: InviteBase & { qrImageUrl: string }) => ({
  subject: subjectLine(`Benvenuto in ${asdName} - Attiva la tua app`),
  html: `
        <div style="font-family: sans-serif; max-width: 600px; margin: auto; border: 1px solid #eee; padding: 30px; border-radius: 12px;">
          <div style="text-align: center; margin-bottom: 20px;">
             <h2 style="color: #1a1a1a; margin-bottom: 5px;">Ciao ${escapeHtml(name)}!</h2>
             <p style="color: #666;">Benvenuto nell'app ufficiale di <b>${escapeHtml(asdName)}</b>.</p>
          </div>

          <div style="background-color: #f9fafb; border: 1px solid #e5e7eb; padding: 20px; border-radius: 8px; text-align: center; margin: 25px 0;">
            <p style="font-size: 10px; text-transform: uppercase; letter-spacing: 1px; color: #9ca3af; margin: 0 0 10px 0;">Codice Attivazione</p>
            <div style="font-family: monospace; font-size: 32px; font-weight: bold; letter-spacing: 6px; color: #111827;">
              ${escapeHtml(code)}
            </div>
          </div>

          <div style="text-align: center; margin: 30px 0;">
            <p style="font-size: 14px; color: #4b5563; margin-bottom: 20px;">Scansiona il QR o clicca il pulsante per attivare la tessera:</p>
            <div style="margin-bottom: 25px;">
              <img src="${escapeHtml(qrImageUrl)}" width="140" height="140" alt="QR Code" style="display: block; margin: auto; border: 4px solid #fff;" />
            </div>
            <a href="${escapeHtml(joinLink)}" style="background-color: #111827; color: #fbbf24; padding: 14px 28px; text-decoration: none; border-radius: 8px; font-weight: bold; font-size: 14px; text-transform: uppercase; letter-spacing: 1px; display: inline-block;">
              Attiva Membership
            </a>
          </div>

          <p style="font-size: 11px; color: #9ca3af; text-align: center; margin-top: 40px;">
            Associazione: ${escapeHtml(asdName)}${testNote(originalRecipient)}
          </p>
        </div>
      `
})
