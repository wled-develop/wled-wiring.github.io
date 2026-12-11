# TODO: Komponenteneditor und lokale Komponenten

Stand: 2026-06-17

## API Sicherheit

- [x] `api/gate_post2.php`: Rate-Limit-Dateien mit exklusivem Locking lesen und schreiben.
- [x] `api/gate_post2.php`: `CONTENT_LENGTH` vor dem Lesen des Request-Bodys begrenzen.
- [x] `api/gate_post2.php`: Fehlerunterdrueckung mit `@` durch explizite Pruefungen und Server-Logging ersetzen.
- [x] `api/gate_post2.php`: Grobe Payload-Validierung fuer Diagramm- und Komponenten-Shares ergaenzen.
- [x] `api/gate_post2.php`: CORS-Preflight fuer erlaubte GitHub-Pages-Origin und lokale Test-Origin beantworten.

## Produktentscheidungen

- Der Editor bearbeitet bei lokalen Komponenten immer die lokale Vorlage, nie nur eine einzelne platzierte Node.
- Bereits platzierte Instanzen werden nach Aenderung einer lokalen Vorlage nicht automatisch aktualisiert. Der Nutzer muss das Update bestaetigen.
- Lokale Komponenten mit Validierungsfehlern duerfen als Entwurf existieren, erscheinen aber nicht in der Sidebar.
- Lokale Komponenten erscheinen ausschliesslich im Bereich `Lokale Komponenten`, nicht in der normalen Komponentenliste.

## Prioritaet hoch

- [x] Node-Toolbar-Edit fuer lokale Komponenten korrigieren: ueber `componentRef.packageId` genau die lokale Vorlage oeffnen, nicht einen leeren Editor.
- [x] Editor-Aufrufe vereinheitlichen: `new`, `editLocalTemplate`, `copyCoreAsLocal`; keinen Modus `editPlacedNodeOnly` anbieten.
- [x] Nach `Als lokale Komponente speichern` lokale Komponentenliste in der Hauptanwendung aktualisieren, damit neu gezogene Komponenten sofort die aktuelle Vorlage verwenden.
- [x] Update-Hinweis fuer bereits platzierte Instanzen nach Vorlagenaenderung aktiv anzeigen und erst nach Nutzerbestaetigung anwenden.
- [x] Template-Update-Logik auf aktuelle Registry-/Local-Storage-Daten umstellen; nicht auf einen einmalig erzeugten `ComponentList`-Snapshot verlassen.
- [x] Lokale Komponenten aus der normalen Komponentenliste entfernen bzw. dort bewusst nicht anzeigen; sie gehoeren nur in `LocalComponentPage`.

## Prioritaet mittel

- [x] `Lokal speichern` in `Lokal als Entwurf speichern` umbenennen und in `de/en/zh` konsistent uebersetzen.
- [x] Drafts im Editor loeschbar machen.
- [x] Handle-ID-Aenderungen referenziell migrieren: `VoutDependency`, `relatedToHandle`, `controllableBy`, `internalConnections`, Simulation-Terminals.
- [x] Handle-Loeschen referenziell behandeln: abhaengige Referenzen entfernen oder als klare Validierungsfehler anzeigen.
- [x] Field-ID-Aenderungen referenziell migrieren: `hideConditions`, Simulation-Parameter `{field: ...}` und `{select: ...}`.
- [x] Fokusverlust beim Editieren der Anschluss-ID beheben; Card-Key darf nicht von `activeHandle.id` abhaengen.

## Prioritaet niedrig

- [x] Mehrsprachige Eingabe fuer Komponentenname, Kurzbeschreibung, Beschreibung, Handle-Namen, Feldnamen und Select-Optionen anbieten.
- [x] Runtime-/Expertenoptionen im UI-Mode besser abdecken oder mit Hilfetexten versehen.
- [x] Farbmodell fuer Handle-Randfarbe und Wire-Farbe klaeren: beliebige Farben auf Wire-Presets begrenzen.
- [ ] Regression pruefen: neue lokale Komponente, lokale Vorlage bearbeiten, neue Instanz ziehen, platzierte Instanz bestaetigt aktualisieren, Draft invalid speichern, Draft loeschen, Export/Import, Checks, Simulation.


## Review 2026-12-11: offene Punkte mit Inhaberentscheidung

- [ ] Simulationsdaten fuer `AN_RGB_24V_120LPM` und `IRLZ44N` fehlen. Entscheidung Inhaber 2026-12-11: vorerst keine Daten. Beide stehen als bekannte Luecken in `tests/unit/catalogSimulation.test.ts`. Hinweis: `AN_RGB_24V_120LPM` hatte in 4517dcc einen Simulationsblock, der in b092bfd ("Correct analogue strips data; validated") wieder entfernt wurde; dieser fruehere Datensatz ist nicht validiert.
- [ ] Beispiel 1 (`test_examples/example1.json`, auch im Beispiel-Store): Die Masseleitung Netzteil -> DC/DC (Leitung 16, 0,5 mm²) loest die Warnung `source-wire-cross-section-too-small` aus. 0,75 mm² behebt sie, ueberschreitet aber den empfohlenen Querschnitt am GND-Pin des DC/DC; ab 1,0 mm² ist es ein Fehler. Entscheidung Inhaber 2026-12-11: Die Beispiele sollen ohne Befund durch den Diagramm-Check gehen; dafuer braucht Beispiel 1 eine andere Verdrahtung (Vorschlag: dicke Masse bis zu einem Verteilpunkt, duenner Abzweig zum DC/DC). Bis dahin steht der Befund als erwartet in `tests/unit/examples.test.ts`.
- [ ] Einpassen auf dem Handy: Der Standard-Mindestzoom von React Flow (0,5) begrenzt das Einpassen (auch beim Einpassen-Knopf, schon vor dem Review so). Beispiel 1 bei 390x844: 9 von 22 Bauteilen bleiben ausserhalb. Ein kleinerer `minZoom` ist eine UX-Entscheidung des Inhabers.
