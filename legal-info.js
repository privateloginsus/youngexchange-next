// Contatti condivisi tra assistenza, footer e pagine legali.
window.YE_CONTACTS = {
  email: 'youngexchange@pec-dev.it',
  phone: '+39 06 8715 3493',
  hours: {
    it: 'dal lunedì al venerdì, dalle 9:00 alle 19:00 (ora italiana)',
    en: 'Monday to Friday, 9:00–19:00 (Italian time)'
  },
  responseTime: { it: 'quasi immediati', en: 'almost immediate' }
};

// DATI SOCIETARI DELL'OPERATORE: unico file da compilare a mano.
// Le pagine termini.html e privacy.html e il footer del sito leggono SOLO da qui.
// Campo vuoto ("") → sul sito compare "[da inserire]" (la ragione sociale accanto al copyright, se vuota, non compare).
window.YE_LEGAL_INFO = {
  ragioneSociale: '',
  partitaIvaCodiceFiscale: '',
  partitaIvaEuropea: '',
  sedeLegale: 'Torino (TO), Italia',
  numeroRea: '',
  pec: 'youngexchange@pec-dev.it',
  codiceLei: '',
  codiceAteco: '62.10.00',
  dataCostituzione: '29 Maggio 2018',
  emailContatti: window.YE_CONTACTS.email,
  // Data di ultimo aggiornamento dei Termini e condizioni e dell'Informativa privacy (es. 07/12/2023)
  ultimoAggiornamento: '10/12/2023',
  // INFORMATIVA PRIVACY (privacy.html): campi da compilare a cura del titolare del trattamento.
  // Responsabile della protezione dei dati (DPO): email o nome, facoltativo; vuoto se non designato.
  responsabileProtezioneDati: 'identità nominativa aggiornata del DPO e la sede legale completa della società sono consultabili nel footer del sito Youngexchange alla voce Privacy Policy Informativa sul trattamento dei dati personali.',
  // Tempi di conservazione, testo libero (es. "per tutta la durata dell'account e 24 mesi dopo la chiusura").
  conservazioneAccount: 'Lo storico degli ordini, degli scambi, dei depositi e dei prelievi viene conservato per 10 anni dalla data di esecuzione di ciascuna operazione, per finalità fiscali (es. Regime Amministrato), civilistiche (art. 2220 c.c.) e di tracciabilità antiriciclaggio.',
  conservazioneOperazioni: 'Lo storico degli ordini, degli scambi, dei depositi e dei prelievi viene conservato per 10 anni dalla data di esecuzione di ciascuna operazione, per finalità fiscali (es. Regime Amministrato), civilistiche (art. 2220 c.c.) e di tracciabilità antiriciclaggio.',
  conservazioneLog: ' I log tecnici di accesso, gli indirizzi IP e i tracciamenti di sicurezza vengono generalmente conservati per periodi più brevi (tipicamente tra 6 mesi e 24 mesi, salvo esigenze di accertamento di reati o indagini della Autorità Giudiziaria, o fino a 5–10 anni qualora i log siano collegati alla validazione dispositiva di operazioni finanziarie).'
};
