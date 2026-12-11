# Besluitenwidget

Met de besluitenwidget kan besluitvorming zichtbaarder gemaakt worden door besluiten weer te geven in de context van een webpagina.

## `<besluiten-lijst>`: filters

| Attribuut | Waarde |
|---|---|
| `bestuursorganen` | URI's van bestuursorganen, gescheiden door een spatie. |
| `start`, `eind` | Datum van de zitting, `JJJJ-MM-DD`. |
| `besluittypes` | URI's uit de [BesluitType-taxonomie](https://data.vlaanderen.be/id/conceptscheme/BesluitType), gescheiden door een spatie. |
| `titel` | Zoektermen in de titel, gescheiden door een komma. Een besluit past als één term past. Bestaat een term uit meerdere woorden, dan moeten alle woorden in de titel staan. Hoofdletters tellen niet. |

Voorbeeld: jaarrekeningen en meerjarenplannen van gemeenteraad en OCMW-raad sinds 2025.

```html
<besluiten-lijst
  sparql-endpoint="https://probe.stad.gent/sparql"
  bestuursorganen="http://data.lblod.info/id/bestuursorganen/c126b20bc1a94de293b7fceaf998c82e9a7a1d56ba34cbf9992aa4bf01ae2b01 http://data.lblod.info/id/bestuursorganen/ce3232c33d7399f6efc93102e2184c9a8bc24a6d2fcb218582a9eb4e01dfb67f"
  besluittypes="https://data.vlaanderen.be/id/concept/BesluitType/e44c535d-4339-4d15-bdbf-d4be6046de2c https://data.vlaanderen.be/id/concept/BesluitType/f56c645d-b8e1-4066-813d-e213f5bc529f"
  titel="meerjarenplan, jaarrekening stad ocmw"
  start="2025-01-01"
  aantal="20"
  pager="true">
  <span slot="title">Jaarrekening en meerjarenplan</span>
</besluiten-lijst>
```
