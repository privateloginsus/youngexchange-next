// Guide di assistenza: azioni e contenuti sono mantenuti insieme per entrambe le lingue.
window.YE_SUPPORT_CONTENT = {
  it: {
    eyebrow: 'YOUNGEXCHANGE / ASSISTENZA',
    supportTitle: 'Assistenza', supportTabs: 'Sezioni assistenza',
    tabChat: 'Chat', tabFaq: 'FAQ', tabRequests: 'Richieste', tabContacts: 'Contatti',
    title: 'Come possiamo aiutarti?',
    intro: 'Cerca una risposta o scegli un argomento.',
    search: 'Cerca una domanda, es. prelievo, verifica identità',
    faqTitle: 'Domande frequenti',
    faqIntro: 'Trova indicazioni sulle funzioni disponibili nel tuo conto.',
    faqSearch: 'Cerca nelle domande frequenti',
    topics: 'Argomenti', all: 'Tutti gli argomenti', results: 'Domande frequenti',
    noResults: 'Nessuna domanda trovata. Prova con altre parole o parla con noi.',
    security: 'YoungExchange non ti chiede mai password, codici di verifica o chiavi private per chat, email o telefono.',
    service: 'Stato del servizio', prices: 'Prezzi in tempo reale', yes: 'Sì', no: 'No',
    chatAvailable: 'Chat disponibile',
    chatOutside: 'Fuori orario: lasciaci un messaggio, ti risponderemo il prossimo giorno lavorativo',
    chatUnknown: 'Orari della chat non disponibili', chatUnconfigured: 'Chat non configurata',
    hours: 'Orari', responseTime: 'Tempi di risposta',
    helpful: 'Ti è stata utile?', thanks: 'Grazie per il tuo feedback.',
    talk: 'Parla con noi', openChat: 'Apri la chat', request: 'Invia una richiesta',
    requestTitle: 'Invia una richiesta', requestIntro: 'Descrivi il problema: apriremo la chat con il messaggio pronto da controllare e inviare.',
    requestLabel: 'Messaggio', requestHint: 'Non inserire password, codici di verifica o chiavi private.',
    requestEmpty: 'Scrivi un messaggio prima di aprire la chat.',
    topicLabel: 'Argomento', questionLabel: 'Domanda', open: 'Apri',
    notFoundTitle: 'Non hai trovato la risposta?',
    notFoundIntro: 'Contatta l’assistenza tramite la chat o i recapiti disponibili.',
    email: 'Email', phone: 'Telefono',
    categories: [
      { id: 'account', icon: '◈', title: 'Conto e accesso', questions: [
        { id: 'register', question: 'Come mi registro?', answer: 'Dalla schermata di accesso scegli Registrati, inserisci i dati richiesti e invia la richiesta. Se richiesto, conferma l’indirizzo email seguendo il messaggio ricevuto.', steps: ['Apri la schermata di accesso.', 'Scegli Registrati e completa i campi richiesti.', 'Segui le istruzioni mostrate per confermare il conto.'] },
        { id: 'recover', question: 'Ho dimenticato la password: come la recupero?', answer: 'Dalla schermata di accesso scegli Password dimenticata e segui le istruzioni inviate via email.', steps: ['Apri Password dimenticata.', 'Inserisci l’indirizzo email del conto.', 'Apri il link ricevuto e imposta la nuova password.'] },
        { id: 'profile', question: 'Come cambio la password o i dati del profilo?', answer: 'In Sicurezza e impostazioni puoi richiedere il cambio password e aggiornare nome visualizzato e paese.', steps: ['Apri Sicurezza e impostazioni.', 'Scegli Sicurezza per la password o Profilo per i dati modificabili.', 'Segui le istruzioni e salva le modifiche.'], action: 'security', actionLabel: 'Apri Sicurezza e impostazioni' },
        { id: 'protect', question: 'Come proteggo il mio conto?', answer: 'Usa una password unica e robusta, attiva la verifica in due passaggi e non condividere password o codici di verifica.', steps: ['Apri Sicurezza e impostazioni.', 'Attiva la verifica in due passaggi se disponibile.', 'Contatta l’assistenza solo dai canali ufficiali mostrati in questa scheda.'], action: 'security', actionLabel: 'Apri Sicurezza' }
      ] },
      { id: 'identity', icon: '◇', title: 'Verifica identità (KYC)', questions: [
        { id: 'verify', question: 'Perché devo verificare la mia identità?', answer: 'Quando la verifica è richiesta per il conto, serve a completare i controlli di sicurezza previsti dal servizio.', steps: ['Apri Verifica identità per vedere se la procedura è richiesta.'], action: 'kyc', actionLabel: 'Apri Verifica identità' },
        { id: 'kyc-process', question: 'Come funziona la verifica?', answer: 'La procedura guidata raccoglie i dati richiesti, le immagini del documento e un selfie; puoi controllare il riepilogo prima dell’invio.', steps: ['Inserisci i dati personali richiesti.', 'Scatta le immagini richieste del documento e il selfie.', 'Controlla il riepilogo e invia la richiesta; lo stato è visibile nella stessa sezione.'], action: 'kyc', actionLabel: 'Apri Verifica identità' },
        { id: 'documents', question: 'Quali documenti posso usare?', answer: 'Puoi scegliere carta d’identità, passaporto o patente. Il documento deve essere in corso di validità e leggibile nelle immagini.', steps: ['Usa il documento selezionato nella procedura.', 'Inquadra la pagina richiesta per intero, senza tagli o riflessi.'], action: 'kyc', actionLabel: 'Apri Verifica identità' },
        { id: 'photo-storage', question: 'Le immagini del documento e il selfie vengono conservati?', answer: 'No. Le immagini restano nel browser durante lo scatto e non vengono inviate né salvate dal sito. La richiesta invia i dati inseriti, compreso il numero del documento, e gli esiti booleani degli scatti; nel conto vengono mostrate solo le ultime quattro cifre.', steps: ['Dopo ogni scatto l’immagine resta temporaneamente nel browser.', 'Il canvas viene svuotato quando lo scatto è confermato o la fotocamera viene chiusa.', 'La procedura invia i dati del modulo e indica se ogni immagine richiesta è stata acquisita.'], action: 'kyc', actionLabel: 'Apri Verifica identità' },
        { id: 'kyc-required', question: 'Perché non posso operare finché non sono verificato?', answer: 'Se per il tuo conto la verifica è obbligatoria, depositi, prelievi, conversioni e trasferimenti restano bloccati finché lo stato non risulta approvato.', steps: ['Apri Verifica identità e controlla lo stato.', 'Completa o correggi la procedura seguendo le indicazioni mostrate.'], action: 'kyc', actionLabel: 'Controlla lo stato KYC' },
        { id: 'kyc-status', question: 'Dove vedo lo stato della verifica?', answer: 'Lo stato e le eventuali indicazioni sono mostrati nella pagina Verifica identità.', steps: ['Apri Verifica identità.', 'Consulta lo stato della richiesta e gli eventuali dettagli.'], action: 'kyc', actionLabel: 'Vedi lo stato della verifica' }
      ] },
      { id: 'funding', icon: '↕', title: 'Depositi e prelievi', questions: [
        { id: 'deposit', question: 'Come faccio un deposito?', answer: 'Dalla sezione Deposita scegli un asset e richiedi i dati mostrati per quella modalità. Le coordinate o i dettagli possono diventare disponibili dopo la richiesta.', steps: ['Apri Deposita e scegli l’asset.', 'Attendi che i dati siano disponibili e segui le istruzioni visualizzate.', 'Controlla asset e rete prima di inviare fondi.'], action: 'deposit', actionLabel: 'Apri Deposita' },
        { id: 'withdraw', question: 'Come faccio un prelievo?', answer: 'Dalla sezione Preleva scegli un asset disponibile, inserisci importo e destinazione, quindi controlla il riepilogo prima di confermare.', steps: ['Apri Preleva e seleziona l’asset e la rete o modalità disponibili.', 'Inserisci importo e dati di destinazione richiesti.', 'Verifica commissione, totale e destinazione, poi conferma.'], action: 'withdraw', actionLabel: 'Apri Preleva' },
        { id: 'withdraw-unavailable', question: 'Perché il prelievo non è disponibile per alcuni asset?', answer: 'Il modulo abilita solo gli asset e le reti o modalità configurati per i prelievi. Se un’opzione non è selezionabile, il prelievo non è disponibile tramite il modulo.', steps: ['Apri Preleva e controlla le opzioni selezionabili.', 'Non inviare fondi su una rete diversa da quella indicata.'], action: 'withdraw', actionLabel: 'Apri Preleva' },
        { id: 'request-status', question: 'Come controllo lo stato di una richiesta?', answer: 'La sezione Attività mostra lo storico delle richieste e il relativo stato.', steps: ['Apri Attività.', 'Filtra per tipo e seleziona la richiesta per consultarne i dettagli.'], action: 'activity', actionLabel: 'Apri Attività' },
        { id: 'pending', question: 'Perché la mia richiesta è in attesa?', answer: 'Lo stato dipende dal tipo di operazione: per esempio un prelievo può attendere la revisione. Se manca la verifica, il sito mostra l’avviso “Verifica KYC richiesta”.', steps: ['Apri Attività e consulta i dettagli della richiesta.', 'Se compare l’avviso KYC, apri Verifica identità e completa la procedura.'], action: 'activity', actionLabel: 'Apri Attività' }
      ] },
      { id: 'exchange', icon: '⇄', title: 'Conversioni e trasferimenti', questions: [
        { id: 'convert', question: 'Come converto un asset in un altro?', answer: 'In Converti scegli gli asset di partenza e arrivo, inserisci l’importo e controlla il preventivo del server prima di confermare.', steps: ['Apri Converti e scegli gli asset.', 'Inserisci l’importo e controlla il preventivo.', 'Conferma mentre il preventivo è ancora valido.'], action: 'swap', actionLabel: 'Apri Converti' },
        { id: 'quote-expiry', question: 'Perché il preventivo di conversione scade?', answer: 'Il preventivo ha una durata indicata dal conto alla rovescia (15 secondi per impostazione predefinita; il server può configurare una durata diversa). Alla scadenza o se il prezzo cambia, richiedi un nuovo preventivo prima di confermare.', steps: ['Controlla il conto alla rovescia prima di confermare.', 'Se è scaduto o il prezzo è cambiato, attendi il nuovo preventivo e ricontrollalo.'], action: 'swap', actionLabel: 'Apri Converti' },
        { id: 'transfer', question: 'Come faccio un trasferimento interno?', answer: 'Il trasferimento sposta un saldo tra conti YoungExchange e viene registrato solo dopo la conferma del server.', steps: ['Apri Trasferisci.', 'Inserisci valuta, importo e ID del conto destinatario.', 'Controlla i dati e conferma il trasferimento.'], action: 'transfer', actionLabel: 'Apri Trasferisci' },
        { id: 'fees', question: 'Dove vedo le commissioni?', answer: 'Il preventivo di conversione mostra l’eventuale commissione; il modulo Preleva mostra la commissione configurata per l’asset prima della conferma. Controlla sempre il riepilogo aggiornato.', steps: ['In Converti controlla il preventivo del server.', 'In Preleva controlla la voce Commissione prima di confermare.'], action: 'withdraw', actionLabel: 'Apri Preleva' },
        { id: 'limits', question: 'Dove vedo gli importi minimi e i limiti?', answer: 'In Preleva il modulo mostra il saldo disponibile e applica l’eventuale importo minimo configurato per l’asset. In Converti puoi usare solo il saldo disponibile; controlla i messaggi mostrati nel modulo.', steps: ['Apri l’operazione e seleziona l’asset.', 'Controlla saldo disponibile, importo inserito e messaggi prima di confermare.'], action: 'withdraw', actionLabel: 'Apri Preleva' }
      ] },
      { id: 'markets', icon: '⌁', title: 'Mercati e quotazioni', questions: [
        { id: 'price-source', question: 'Da dove arrivano i prezzi?', answer: 'I prezzi usati per le operazioni provengono dal feed del server, aggiornato ogni minuto. I prezzi e i grafici nei Mercati sono indicativi e possono usare anche il feed di mercato in tempo reale.', steps: ['Apri Mercati per consultare i prezzi e i grafici indicativi.', 'Per una conversione fai sempre riferimento al preventivo mostrato nel modulo.'], action: 'markets', actionLabel: 'Apri Mercati' },
        { id: 'stale-prices', question: 'Cosa significa “Dati non aggiornati”?', answer: 'La segnalazione compare quando i prezzi del server hanno almeno cinque minuti. Un preventivo che dipende da prezzi non aggiornati può non essere disponibile finché i dati non si rinnovano.', steps: ['Controlla di nuovo Mercati dopo l’aggiornamento dei dati.', 'In Converti richiedi un nuovo preventivo prima di procedere.'], action: 'markets', actionLabel: 'Apri Mercati' },
        { id: 'candles', question: 'Come leggo il grafico a candele?', answer: 'Ogni candela rappresenta l’intervallo selezionato. Il corpo mostra apertura e chiusura; le linee sottili indicano massimo e minimo. Verde indica una chiusura pari o superiore all’apertura, rosso una chiusura inferiore.', steps: ['Seleziona un intervallo nel grafico.', 'Confronta il corpo e le estremità della candela per leggere i valori del periodo.'], action: 'markets', actionLabel: 'Apri Mercati' },
        { id: 'stable-chart', question: 'Perché le stablecoin si aprono con un grafico a linea?', answer: 'Per gli asset identificati come stablecoin il grafico usa automaticamente la linea, così le variazioni contenute risultano più facili da distinguere.', steps: ['Apri la scheda della stablecoin in Mercati.', 'La vista a linea viene selezionata automaticamente.'], action: 'markets', actionLabel: 'Apri Mercati' },
        { id: 'indicators', question: 'Cosa sono MA20 ed EMA50?', answer: 'Sono indicatori disponibili sul grafico: MA20 è la media mobile semplice su 20 periodi, EMA50 è la media mobile esponenziale su 50 periodi. Riassumono l’andamento passato e non garantiscono quello futuro.', steps: ['Apri il grafico di un asset.', 'Attiva MA20 o EMA50 nella barra degli indicatori.'], action: 'markets', actionLabel: 'Apri Mercati' },
        { id: 'assets', question: 'Quali asset posso scambiare?', answer: 'L’elenco mostrato viene caricato dal servizio e può cambiare; non è un elenco fisso. Converti mostra gli asset attivi restituiti dal servizio.', steps: ['Apri Converti per vedere le opzioni disponibili per il tuo conto.', 'In Mercati consulta gli asset e i dati disponibili.'], action: 'markets', actionLabel: 'Apri Mercati' }
      ] },
      { id: 'security', icon: '♢', title: 'Sicurezza', questions: [
        { id: 'phishing', question: 'Come riconosco i messaggi di phishing?', answer: 'YoungExchange non chiede password, codici di verifica o chiavi private via chat, email o telefono. Usa solo i recapiti indicati nella scheda Contatti.', steps: ['Non aprire link sospetti e non condividere codici o password.', 'Verifica il mittente e contattaci dai canali ufficiali.'], action: 'contacts', actionLabel: 'Apri Contatti' },
        { id: 'suspicious-access', question: 'Ho notato un accesso sospetto: cosa faccio?', answer: 'Cambia subito la password dalle impostazioni di sicurezza e contatta l’assistenza dalla chat.', steps: ['Apri Sicurezza e impostazioni e richiedi il cambio password.', 'Apri la chat e descrivi l’attività sospetta senza includere password o codici.'], action: 'security', actionLabel: 'Apri Sicurezza' }
      ] },
      { id: 'support', icon: '✉', title: 'Assistenza', questions: [
        { id: 'contact-support', question: 'Come contatto l’assistenza?', answer: 'Apri la chat oppure usa email e telefono qui sotto. Orari e tempi di risposta sono quelli indicati nella configurazione dei contatti.', steps: ['Scegli Apri la chat oppure usa uno dei recapiti mostrati.', 'Per una richiesta più rapida, indica l’argomento senza condividere dati segreti.'], action: 'contacts', actionLabel: 'Vedi Contatti' }
      ] }
    ]
  },
  en: {
    eyebrow: 'YOUNGEXCHANGE / SUPPORT',
    supportTitle: 'Support', supportTabs: 'Support sections',
    tabChat: 'Chat', tabFaq: 'FAQ', tabRequests: 'Requests', tabContacts: 'Contacts',
    title: 'How can we help?', intro: 'Search for an answer or choose a topic.',
    search: 'Search a question, e.g. withdrawal, identity verification',
    faqTitle: 'Frequently asked questions',
    faqIntro: 'Find guidance on the features available in your account.',
    faqSearch: 'Search frequently asked questions',
    topics: 'Topics', all: 'All topics', results: 'Frequently asked questions',
    noResults: 'No questions found. Try different words or talk to us.',
    security: 'YoungExchange will never ask for your password, verification codes or private keys by chat, email or phone.',
    service: 'Service status', prices: 'Real-time prices', yes: 'Yes', no: 'No',
    chatAvailable: 'Chat available',
    chatOutside: 'Outside business hours: leave us a message and we will reply the next working day',
    chatUnknown: 'Chat hours unavailable', chatUnconfigured: 'Chat not configured',
    hours: 'Hours', responseTime: 'Response time',
    helpful: 'Was this answer helpful?', thanks: 'Thank you for your feedback.',
    talk: 'Talk to us', openChat: 'Open chat', request: 'Send a request',
    requestTitle: 'Send a request', requestIntro: 'Describe the issue: we will open the chat with your message ready to review and send.',
    requestLabel: 'Message', requestHint: 'Do not include passwords, verification codes or private keys.',
    requestEmpty: 'Enter a message before opening the chat.',
    topicLabel: 'Topic', questionLabel: 'Question', open: 'Open',
    notFoundTitle: 'Didn’t find your answer?',
    notFoundIntro: 'Contact support by chat or using the contact details below.',
    email: 'Email', phone: 'Phone',
    categories: [
      { id: 'account', icon: '◈', title: 'Account and access', questions: [
        { id: 'register', question: 'How do I register?', answer: 'On the sign-in screen, choose Register, enter the requested details and submit. If prompted, confirm your email address using the message you receive.', steps: ['Open the sign-in screen.', 'Choose Register and complete the required fields.', 'Follow the instructions shown to confirm your account.'] },
        { id: 'recover', question: 'I forgot my password. How can I reset it?', answer: 'On the sign-in screen, choose Forgot password and follow the instructions sent by email.', steps: ['Open Forgot password.', 'Enter the email address for your account.', 'Open the link you receive and set a new password.'] },
        { id: 'profile', question: 'How do I change my password or profile details?', answer: 'In Security & Settings, you can request a password change and update your display name and country.', steps: ['Open Security & Settings.', 'Choose Security for your password or Profile for editable details.', 'Follow the instructions and save your changes.'], action: 'security', actionLabel: 'Open Security & Settings' },
        { id: 'protect', question: 'How do I protect my account?', answer: 'Use a strong, unique password, enable two-step verification and never share your password or verification codes.', steps: ['Open Security & Settings.', 'Enable two-step verification if available.', 'Contact support only through the official channels shown in this panel.'], action: 'security', actionLabel: 'Open Security' }
      ] },
      { id: 'identity', icon: '◇', title: 'Identity verification (KYC)', questions: [
        { id: 'verify', question: 'Why do I need to verify my identity?', answer: 'When verification is required for your account, it is part of the service’s security checks.', steps: ['Open Identity verification to see whether the process is required.'], action: 'kyc', actionLabel: 'Open Identity verification' },
        { id: 'kyc-process', question: 'How does verification work?', answer: 'The guided process collects the requested details, document images and a selfie; you can review the summary before submitting.', steps: ['Enter the requested personal details.', 'Capture the required document images and selfie.', 'Review and submit the request; its status appears in the same section.'], action: 'kyc', actionLabel: 'Open Identity verification' },
        { id: 'documents', question: 'Which documents can I use?', answer: 'You can choose an identity card, passport or driving licence. The document must be valid and readable in the images.', steps: ['Use the document selected in the process.', 'Capture the requested page in full, without cropping or glare.'], action: 'kyc', actionLabel: 'Open Identity verification' },
        { id: 'photo-storage', question: 'Are my document images and selfie stored?', answer: 'No. Images stay in the browser while being captured and are not sent or saved by the site. The request sends the entered details, including the document number, and boolean capture results; only the last four digits are shown in the account.', steps: ['After capture, an image stays temporarily in the browser.', 'The canvas is cleared when the capture is confirmed or the camera is closed.', 'The process submits the form data and indicates whether each required image was captured.'], action: 'kyc', actionLabel: 'Open Identity verification' },
        { id: 'kyc-required', question: 'Why can’t I use operations until verification is complete?', answer: 'If verification is mandatory for your account, deposits, withdrawals, conversions and transfers remain blocked until the status is approved.', steps: ['Open Identity verification and check the status.', 'Complete or correct the process using the instructions shown.'], action: 'kyc', actionLabel: 'Check KYC status' },
        { id: 'kyc-status', question: 'Where can I see my verification status?', answer: 'The status and any instructions are shown on the Identity verification page.', steps: ['Open Identity verification.', 'Review the request status and any available details.'], action: 'kyc', actionLabel: 'View verification status' }
      ] },
      { id: 'funding', icon: '↕', title: 'Deposits and withdrawals', questions: [
        { id: 'deposit', question: 'How do I make a deposit?', answer: 'In Deposit, choose an asset and request the details shown for that method. Coordinates or details may become available after you submit the request.', steps: ['Open Deposit and choose an asset.', 'Wait until the details are available and follow the instructions shown.', 'Check the asset and network before sending funds.'], action: 'deposit', actionLabel: 'Open Deposit' },
        { id: 'withdraw', question: 'How do I make a withdrawal?', answer: 'In Withdraw, choose an available asset, enter the amount and destination, then review the summary before confirming.', steps: ['Open Withdraw and select an available asset and network or method.', 'Enter the amount and required destination details.', 'Check the fee, total and destination, then confirm.'], action: 'withdraw', actionLabel: 'Open Withdraw' },
        { id: 'withdraw-unavailable', question: 'Why can’t I withdraw some assets?', answer: 'The form enables only assets and networks or methods configured for withdrawals. If an option cannot be selected, withdrawals are not available for it through the form.', steps: ['Open Withdraw and check the selectable options.', 'Do not send funds over a network other than the one shown.'], action: 'withdraw', actionLabel: 'Open Withdraw' },
        { id: 'request-status', question: 'How do I check a request’s status?', answer: 'Activity shows your request history and its status.', steps: ['Open Activity.', 'Filter by type and select a request to review its details.'], action: 'activity', actionLabel: 'Open Activity' },
        { id: 'pending', question: 'Why is my request pending?', answer: 'The status depends on the operation type; for example, a withdrawal may be awaiting review. If verification is missing, the site shows the notice “Verifica KYC richiesta”.', steps: ['Open Activity and review the request details.', 'If you see the KYC notice, open Identity verification and complete the process.'], action: 'activity', actionLabel: 'Open Activity' }
      ] },
      { id: 'exchange', icon: '⇄', title: 'Conversions and transfers', questions: [
        { id: 'convert', question: 'How do I convert one asset to another?', answer: 'In Convert, choose the source and destination assets, enter the amount and review the server quote before confirming.', steps: ['Open Convert and choose the assets.', 'Enter the amount and review the quote.', 'Confirm while the quote is still valid.'], action: 'swap', actionLabel: 'Open Convert' },
        { id: 'quote-expiry', question: 'Why does a conversion quote expire?', answer: 'The quote has a duration shown by the countdown (15 seconds by default; the server can set a different duration). When it expires or the price changes, request a new quote before confirming.', steps: ['Check the countdown before confirming.', 'If it expires or the price changes, wait for the new quote and review it.'], action: 'swap', actionLabel: 'Open Convert' },
        { id: 'transfer', question: 'How do I make an internal transfer?', answer: 'A transfer moves a balance between YoungExchange accounts and is recorded only after server confirmation.', steps: ['Open Transfer.', 'Enter the currency, amount and recipient account ID.', 'Review the details and confirm the transfer.'], action: 'transfer', actionLabel: 'Open Transfer' },
        { id: 'fees', question: 'Where can I see fees?', answer: 'The conversion quote shows any applicable fee; the Withdraw form shows the fee configured for the asset before confirmation. Always review the current summary.', steps: ['In Convert, check the server quote.', 'In Withdraw, check the Fee field before confirming.'], action: 'withdraw', actionLabel: 'Open Withdraw' },
        { id: 'limits', question: 'Where can I see minimum amounts and limits?', answer: 'In Withdraw, the form shows your available balance and applies any configured minimum amount for the asset. Convert checks your available balance; review the messages shown in the form.', steps: ['Open the operation and select an asset.', 'Check your available balance, entered amount and any messages before confirming.'], action: 'withdraw', actionLabel: 'Open Withdraw' }
      ] },
      { id: 'markets', icon: '⌁', title: 'Markets and prices', questions: [
        { id: 'price-source', question: 'Where do prices come from?', answer: 'Prices used for operations come from the server feed, which is updated every minute. Prices and charts in Markets are indicative and may also use the live market feed.', steps: ['Open Markets to view indicative prices and charts.', 'For a conversion, always rely on the quote shown in the form.'], action: 'markets', actionLabel: 'Open Markets' },
        { id: 'stale-prices', question: 'What does “Data is out of date” mean?', answer: 'The notice appears when server prices are at least five minutes old. A quote that depends on stale prices may be unavailable until the data is refreshed.', steps: ['Check Markets again after the data refreshes.', 'In Convert, request a new quote before proceeding.'], action: 'markets', actionLabel: 'Open Markets' },
        { id: 'candles', question: 'How do I read a candlestick chart?', answer: 'Each candle represents the selected interval. Its body shows open and close; thin lines show the high and low. Green means the close is at or above the open; red means it is below.', steps: ['Select an interval in the chart.', 'Compare the body and wicks to read that period’s values.'], action: 'markets', actionLabel: 'Open Markets' },
        { id: 'stable-chart', question: 'Why do stablecoins open as a line chart?', answer: 'For assets identified as stablecoins, the chart automatically uses a line so their smaller movements are easier to distinguish.', steps: ['Open a stablecoin’s page in Markets.', 'The line view is selected automatically.'], action: 'markets', actionLabel: 'Open Markets' },
        { id: 'indicators', question: 'What are MA20 and EMA50?', answer: 'They are chart indicators: MA20 is a 20-period simple moving average and EMA50 is a 50-period exponential moving average. They summarize past movement and do not guarantee future results.', steps: ['Open an asset chart.', 'Enable MA20 or EMA50 in the indicator toolbar.'], action: 'markets', actionLabel: 'Open Markets' },
        { id: 'assets', question: 'Which assets can I trade?', answer: 'The list is loaded from the service and may change; it is not a fixed list. Convert shows the active assets returned by the service.', steps: ['Open Convert to see the options available for your account.', 'In Markets, review the available assets and data.'], action: 'markets', actionLabel: 'Open Markets' }
      ] },
      { id: 'security', icon: '♢', title: 'Security', questions: [
        { id: 'phishing', question: 'How can I recognize phishing messages?', answer: 'YoungExchange will never ask for passwords, verification codes or private keys by chat, email or phone. Use only the contact details in the Contacts tab.', steps: ['Do not open suspicious links or share codes or passwords.', 'Check the sender and contact us through official channels.'], action: 'contacts', actionLabel: 'Open Contacts' },
        { id: 'suspicious-access', question: 'I noticed a suspicious login. What should I do?', answer: 'Change your password immediately in Security settings and contact support by chat.', steps: ['Open Security & Settings and request a password change.', 'Open chat and describe the suspicious activity without including passwords or codes.'], action: 'security', actionLabel: 'Open Security' }
      ] },
      { id: 'support', icon: '✉', title: 'Support', questions: [
        { id: 'contact-support', question: 'How do I contact support?', answer: 'Open chat or use the email and phone details below. Hours and response times come from the contact configuration.', steps: ['Choose Open chat or use one of the contact details shown.', 'For a faster review, state the topic without sharing secret information.'], action: 'contacts', actionLabel: 'View Contacts' }
      ] }
    ]
  }
};
