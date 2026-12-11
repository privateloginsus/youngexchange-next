# Prompt per Codespaces: (A) candele rosse e verdi, (B) lista mercati più professionale

## A. Correggi il grafico a candele (urgente)
Dopo gli ultimi aggiornamenti il grafico "Analisi dei mercati" mostra TUTTE le candele rosse, anche nei rialzi. Prima erano verdi (chiusura >= apertura) e rosse (chiusura < apertura). Inoltre l'etichetta di prezzo sul bordo destro (es. 43.620,60) non coincide con la chiusura dell'ultima candela (43.335,20).
1. Trova perché: controlla (a) come vengono normalizzate le candele (ordine open/high/low/close e timestamp in secondi, non secondi/millisecondi misti), (b) l'unione tra candele storiche e tick live (ye-pro-chart.js, ye-chart-math.js, ye-prices.js): l'apertura di una candela deve restare quella dell'inizio intervallo e non essere sovrascritta dal tick, (c) upColor/downColor e i campi color/borderColor/wickColor della serie candlestick, (d) che nessun codice imposti il colore per ogni candela in base al confronto sbagliato (per esempio con la chiusura attuale, o con un valore undefined).
2. Regola: candela verde (#2ee59d) se close >= open, rossa (#ff5d6c) se close < open. Heikin Ashi con la stessa regola sui valori Heikin Ashi. Il volume segue il colore della candela.
3. L'etichetta di ultimo prezzo e la linea tratteggiata devono usare la chiusura dell'ultima candela, che deve coincidere con il prezzo grande accanto al titolo.
4. Aggiungi un test (tests/ye-chart-colors.test.js) con una serie di esempio: candele in salita verdi, in discesa rosse, doji (open=close) verdi; e un test che un tick live non modifica l'open della candela corrente.
5. Nessun errore in console; non toccare vendor/lightweight-charts/NOTICE.

## B. Lista "mercati/asset" più professionale
Rifai la grafica della lista asset a destra del grafico mantenendo lo stile del sito (verde scuro, riquadri con bagliore, barra colorata a sinistra con il colore dell'asset). Usa come modello l'anteprima `anteprima-lista-mercati.html` che ti allego.
1. Barra superiore: ricerca "Cerca moneta…", ordinamento per Prezzo e per 24h (clic alterna crescente/decrescente, con freccia che indica la direzione), filtri a pillole: Tutti, Preferiti, Crypto, Stablecoin.
2. Intestazione colonne: Asset, Andamento, Prezzo, 24h. Righe compatte con: icona rotonda, simbolo in grassetto, nome sotto in grigio, mini grafico, prezzo allineato a destra con cifre tabulari, variazione 24h in un badge verde/rosso (— grigio se non disponibile), stella preferiti.
3. Riga selezionata evidenziata e collegata al grafico principale; al passaggio del mouse un leggero sfondo.
4. Colori mini grafico e badge: verde se variazione >= 0, rosso se negativa, coerenti con il grafico a candele. Variazione e mini grafico devono basarsi sugli stessi dati della lista (ye_prices/store), non numeri diversi in punti diversi.
5. Preferiti: salvali in localStorage con try/catch.
6. Prezzi sotto 0,01 € con 8 decimali (SHIB, PEPE). Un asset senza prezzo mostra "—" e riga attenuata, non zero.
7. Mobile: stessa lista, colonna "Andamento" nascosta sotto 480 px, altezza lista scorrevole, intestazione fissa.
8. Aggiorna la lista in tempo reale con lo store dei prezzi, evidenziando per 600 ms il prezzo che cambia (verde se sale, rosso se scende) senza far saltare il layout.
9. Non cambiare la logica delle operazioni. Nessun errore in console. Dimmi i file modificati.
