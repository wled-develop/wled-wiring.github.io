# Verbesserungsvorschläge (Konzept)

Stand: 2026-12-14

Sammlung offener Vorschläge zum Konzept und zur Umsetzung, die noch nicht freigegeben sind. Umgesetzte Punkte werden hier entfernt und in das passende Konzeptdokument übernommen. Grundlage der ersten Einträge ist das Review vom 2026-12-11 (Befund-IDs I-xx Implementierung, R-xx Regeln, S-xx Simulation).

## Bereits umgesetzt (zur Einordnung)

- Tests, CI und Fixtures, Tempo beim Ziehen, kleine Fehler, Katalogtest, Umstieg auf React Flow 13 (Stufen WR0–WR4, 2026-12-11).
- Anzeigezustand getrennt (I-11, zweiter Teil von I-04; Stufe WR5, 2026-12-12), siehe `UI_STATE_CONCEPT.MD`.
- Geometrie-Schicht für Leitungen (I-10, I-02; Stufe WR6, 2026-12-12), siehe `WIRE_GEOMETRY_CONCEPT.MD`.
- Diagramm-Aktionen und unveränderliche Daten (I-12, I-13, I-07, erster Teil von I-04; Stufe WR7, 2026-12-14), siehe `DIAGRAM_STATE_CONCEPT.MD`.

## Architektur

- **Nach Bedarf (I-06, I-19, I-21, I-09):** Raster des Pfadfinders einmal je Verbindungsvorgang, eine gemeinsame Drehfunktion für Komponenten, kleineres Bundle (Katalog nachladen, Prüfung und Simulation per `import()`).

## Regeln

- **Merkmale im Komponenten-Editor (Rest von R-01):** eigenes Feld für `traits`; heute nur per JSON-Import oder durch Kopieren eines Katalogbauteils.
- **Pin-Bereich `area` (Rest von R-01):** statt der Namenskonvention `_start`, `_end`, `_middle_N`, die Prüfung, Simulation und Anzeige verwenden.
- **Aufbau (R-05):** `rules.ts` nach Themen aufteilen.

## Simulation

- **Löser (S-03):** Spalten-Index und Neu-Elimination nur bei Zustandswechsel; Ziel deutlich unter 1 s für etwa 1 000 Elemente.
- **Bauteile ohne Simulationsdaten (S-02):** rechnen und als unvollständig kennzeichnen statt die Simulation zu sperren (vom Inhaber grundsätzlich entschieden).
- **Fehlende Simulationsdaten (S-01):** `AN_RGB_24V_120LPM` und `IRLZ44N`, nur mit belegter Datenquelle (Datenblatt oder Messung).
