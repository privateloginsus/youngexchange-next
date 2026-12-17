// Guide di assistenza: azioni e contenuti sono mantenuti insieme per entrambe le lingue.
window.YE_SUPPORT_CONTENT = {
  it: {
    title: 'Come possiamo aiutarti?',
    intro: 'Cerca una risposta o scegli un argomento.',
    search: 'Cerca una domanda, es. prelievo, verifica identità',
    topics: 'Argomenti', all: 'Tutti gli argomenti', results: 'Domande frequenti',
    noResults: 'Nessuna domanda trovata. Prova con altre parole o parla con noi.',
    security: 'YoungExchange non ti chiede mai password, codici di verifica o chiavi private per chat, email o telefono.',
    service: 'Stato del servizio', prices: 'Prezzi in tempo reale', yes: 'Sì', no: 'No',
    chatAvailable: 'Chat disponibile',
    chatOutside: 'Fuori orario: lasciaci un messaggio, ti risponderemo il prossimo giorno lavorativo',
    chatUnknown: 'Orari della chat non disponibili', chatUnconfigured: 'Chat non configurata',
    hours: 'Orari', responseTime: 'Tempi di risposta',
    helpful: 'Questa risposta ti è stata utile?', thanks: 'Grazie per il tuo feedback.',
    talk: 'Parla con noi', openChat: 'Apri la chat', request: 'Invia una richiesta',
    requestTitle: 'Invia una richiesta', requestIntro: 'Descrivi il problema: apriremo la chat con il messaggio pronto da controllare e inviare.',
    requestLabel: 'Messaggio', requestHint: 'Non inserire password, codici di verifica o chiavi private.',
    requestEmpty: 'Scrivi un messaggio prima di aprire la chat.',
    topicLabel: 'Argomento', questionLabel: 'Domanda', open: 'Apri',
    categories: [
      { id: 'account', icon: '◈', title: 'Conto e accesso', questions: [
        { id: 'password', question: 'Come cambio la password?', answer: 'Puoi richiedere un link di reimpostazione per email.', steps: ['Apri Sicurezza e impostazioni.', 'Nella sezione Accesso scegli Cambia password.', 'Segui il link ricevuto via email.'], action: 'security', actionLabel: 'Apri Sicurezza' }
      ] },
      { id: 'identity', icon: '◇', title: 'Verifica identità (KYC)', questions: [
        { id: 'verify', question: 'Come verifico la mia identità?', answer: 'La verifica guidata richiede un documento valido e la fotocamera.', steps: ['Apri Verifica identità.', 'Completa i passaggi con dati, documento, foto e selfie.', 'Controlla il riepilogo e invia la verifica.'], action: 'kyc', actionLabel: 'Apri Verifica identità' },
        { id: 'kyc-status', question: 'Dove vedo lo stato della verifica?', answer: 'La pagina mostra se la verifica è in corso, approvata o non superata.', steps: ['Apri Verifica identità.', 'Controlla lo stato e le eventuali indicazioni mostrate.', 'Se non è stata superata, puoi riprovare.'], action: 'kyc', actionLabel: 'Vedi verifica' }
      ] },
      { id: 'funding', icon: '↕', title: 'Depositi e prelievi', questions: [
        { id: 'deposit', question: 'Come richiedo le coordinate per un deposito?', answer: 'Le coordinate vengono richieste dalla funzione Deposita.', steps: ['Apri Deposita e scegli la valuta.', 'Attendi che le coordinate siano disponibili.', 'Consulta i dati mostrati per il deposito.'], action: 'deposit', actionLabel: 'Apri Deposita' },
        { id: 'withdraw', question: 'Come richiedo un prelievo?', answer: 'Gli asset senza prelievo configurato non sono selezionabili. L’approvazione non equivale a un invio esterno.', steps: ['Apri Preleva e seleziona una valuta disponibile.', 'Inserisci importo e destinazione, scegliendo la rete quando richiesta.', 'Controlla i dati e invia la richiesta.'], action: 'withdraw', actionLabel: 'Apri Preleva' },
        { id: 'status', question: 'Dove controllo lo stato di una richiesta?', answer: 'La sezione Attività mostra le operazioni e il loro stato.', steps: ['Apri Attività.', 'Filtra per tipo e individua la richiesta.', 'Apri il dettaglio per consultare le informazioni disponibili.'], action: 'activity', actionLabel: 'Apri Attività' }
      ] },
      { id: 'exchange', icon: '⇄', title: 'Conversioni e trasferimenti', questions: [
        { id: 'convert', question: 'Come converto un asset?', answer: 'La conversione usa una quotazione del server. Il conto alla rovescia si aggiorna automaticamente: il valore predefinito è 15 secondi, ma il server può indicarne un altro.', steps: ['Apri Converti e scegli gli asset.', 'Inserisci l’importo e controlla la quotazione.', 'Conferma quando la quotazione è disponibile.'], action: 'swap', actionLabel: 'Apri Converti' },
        { id: 'transfer', question: 'Come trasferisco a un altro conto YoungExchange?', answer: 'Il trasferimento interno viene registrato dopo la conferma del server.', steps: ['Apri Trasferisci.', 'Inserisci valuta, importo e ID del destinatario.', 'Controlla i dati e conferma il trasferimento.'], action: 'transfer', actionLabel: 'Apri Trasferisci' }
      ] },
      { id: 'markets', icon: '⌁', title: 'Mercati e quotazioni', questions: [
        { id: 'prices', question: 'Dove consulto le quotazioni?', answer: 'In Mercati puoi consultare i prezzi indicativi e aprire il dettaglio di un asset.', steps: ['Apri Mercati.', 'Cerca o seleziona un asset.', 'Consulta i dati e il grafico disponibili.'], action: 'markets', actionLabel: 'Apri Mercati' }
      ] },
      { id: 'security', icon: '♢', title: 'Sicurezza', questions: [
        { id: 'mfa', question: 'Come attivo la verifica in due passaggi?', answer: 'Puoi configurare la verifica con un’app di autenticazione dalla sezione Sicurezza.', steps: ['Apri Sicurezza e impostazioni.', 'Scegli Attiva accanto a Verifica in due passaggi.', 'Segui le istruzioni e verifica il codice nell’app.'], action: 'security', actionLabel: 'Apri Sicurezza' }
      ] }
    ]
  },
  en: {
    title: 'How can we help?', intro: 'Search for an answer or choose a topic.',
    search: 'Search a question, e.g. withdrawal, identity verification',
    topics: 'Topics', all: 'All topics', results: 'Frequently asked questions',
    noResults: 'No questions found. Try different words or talk to us.',
    security: 'YoungExchange will never ask for your password, verification codes or private keys by chat, email or phone.',
    service: 'Service status', prices: 'Real-time prices', yes: 'Yes', no: 'No',
    chatAvailable: 'Chat available',
    chatOutside: 'Outside business hours: leave us a message and we will reply on the next working day',
    chatUnknown: 'Chat hours unavailable', chatUnconfigured: 'Chat not configured',
    hours: 'Hours', responseTime: 'Response time',
    helpful: 'Was this answer helpful?', thanks: 'Thank you for your feedback.',
    talk: 'Talk to us', openChat: 'Open chat', request: 'Send a request',
    requestTitle: 'Send a request', requestIntro: 'Describe the issue: we will open the chat with your message ready to review and send.',
    requestLabel: 'Message', requestHint: 'Do not include passwords, verification codes or private keys.',
    requestEmpty: 'Enter a message before opening the chat.',
    topicLabel: 'Topic', questionLabel: 'Question', open: 'Open',
    categories: [
      { id: 'account', icon: '◈', title: 'Account and access', questions: [
        { id: 'password', question: 'How do I change my password?', answer: 'You can request a password reset link by email.', steps: ['Open Security & Settings.', 'Under Access, select Change password.', 'Follow the link sent by email.'], action: 'security', actionLabel: 'Open Security' }
      ] },
      { id: 'identity', icon: '◇', title: 'Identity verification (KYC)', questions: [
        { id: 'verify', question: 'How do I verify my identity?', answer: 'The guided verification requires a valid identity document and a camera.', steps: ['Open Identity verification.', 'Complete the steps for your details, document, photos and selfie.', 'Review and submit your verification.'], action: 'kyc', actionLabel: 'Open Identity verification' },
        { id: 'kyc-status', question: 'Where can I see my verification status?', answer: 'The page shows whether verification is pending, approved or unsuccessful.', steps: ['Open Identity verification.', 'Check the status and any instructions shown.', 'If unsuccessful, you can try again.'], action: 'kyc', actionLabel: 'View verification' }
      ] },
      { id: 'funding', icon: '↕', title: 'Deposits and withdrawals', questions: [
        { id: 'deposit', question: 'How do I request deposit details?', answer: 'Deposit details are requested using Deposit.', steps: ['Open Deposit and choose a currency.', 'Wait for the deposit details to become available.', 'Review the details shown for your deposit.'], action: 'deposit', actionLabel: 'Open Deposit' },
        { id: 'withdraw', question: 'How do I request a withdrawal?', answer: 'Assets without configured withdrawals cannot be selected. Approval does not mean an external transfer has been sent.', steps: ['Open Withdraw and select an available currency.', 'Enter the amount and destination, choosing a network when required.', 'Review the details and submit the request.'], action: 'withdraw', actionLabel: 'Open Withdraw' },
        { id: 'status', question: 'Where can I check a request’s status?', answer: 'Activity shows transactions and their status.', steps: ['Open Activity.', 'Filter by type and find the request.', 'Open its details to see the available information.'], action: 'activity', actionLabel: 'Open Activity' }
      ] },
      { id: 'exchange', icon: '⇄', title: 'Conversions and transfers', questions: [
        { id: 'convert', question: 'How do I convert an asset?', answer: 'Conversion uses a server quote. The countdown refreshes automatically: the default is 15 seconds, but the server may specify a different duration.', steps: ['Open Convert and choose the assets.', 'Enter the amount and review the quote.', 'Confirm when the quote is available.'], action: 'swap', actionLabel: 'Open Convert' },
        { id: 'transfer', question: 'How do I transfer to another YoungExchange account?', answer: 'An internal transfer is recorded after server confirmation.', steps: ['Open Transfer.', 'Enter the currency, amount and recipient ID.', 'Review the details and confirm the transfer.'], action: 'transfer', actionLabel: 'Open Transfer' }
      ] },
      { id: 'markets', icon: '⌁', title: 'Markets and prices', questions: [
        { id: 'prices', question: 'Where can I view prices?', answer: 'Markets shows indicative prices and lets you open an asset’s details.', steps: ['Open Markets.', 'Search for or select an asset.', 'Review the available data and chart.'], action: 'markets', actionLabel: 'Open Markets' }
      ] },
      { id: 'security', icon: '♢', title: 'Security', questions: [
        { id: 'mfa', question: 'How do I enable two-step verification?', answer: 'You can set up verification with an authenticator app in Security.', steps: ['Open Security & Settings.', 'Select Enable next to two-step verification.', 'Follow the instructions and verify the code in your app.'], action: 'security', actionLabel: 'Open Security' }
      ] }
    ]
  }
};
