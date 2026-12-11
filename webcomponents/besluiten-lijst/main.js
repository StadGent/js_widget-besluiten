class BesluitenLijst extends HTMLElement {

  constructor() {
    super();
    this.amount = parseInt(this.getAttribute('aantal')) || 10;
    this.pager = this.getAttribute('pager') !== null;
    this.offset = 0;
    this.maxCount = 1000;
  }

  connectedCallback() {
    this.ensureIconFont();
    this.getBesluiten();
  }

  // @font-face rules inside a shadow root are ignored, so the icon glyphs would be drawn with
  // the host page's "gent-icons-v6", which is often another version with different codepoints.
  // Register the styleguide's font under our own name on the document, limited to the private
  // use area so text in pseudo-elements still falls back to Fira Sans.
  ensureIconFont() {
    if (document.getElementById('besluiten-widget-icon-font')) return;
    const style = document.createElement('style');
    style.id = 'besluiten-widget-icon-font';
    style.textContent = `
      @font-face {
        font-family: "besluiten-widget-icons";
        font-display: swap;
        src: url("https://stijlgids.stad.gent/v6/styleguide/fonts/gent-icons-v6.woff2") format("woff2");
        unicode-range: U+E000-F8FF;
      }
    `;
    document.head.appendChild(style);
  }

  createDetail(besluit) {
    return `
      <besluiten-detail
        titel="${besluit.title.value}"
        orgaan="${besluit.orgaan.value}"
        datum="${besluit.zitting_datum.value}"
        url="${besluit.url.value}"
        status="${besluit.status?.value || ''}"
      ></besluiten-detail>
    `;
  }

  renderResults(besluiten) {
    if (!this.shadowRoot) {  // Only attach a shadow root if one does not exist
      const template = this.getTemplate();
      this.attachShadow({mode: 'open'}).appendChild(
          template.cloneNode(true)
      );
    }

    let list = "";
    besluiten.forEach(besluit => {
      list += this.createDetail(besluit);
    });

    this.shadowRoot.querySelectorAll(".js-resolutions-items")[0].innerHTML = list;

    if (this.pager) {
      this.shadowRoot.querySelectorAll(".pager")[0].innerHTML = this.getPager();

      this.nextButton = this.shadowRoot.querySelector('#js-pager-next');
      if (this.nextButton) {
        // FIX: use onclick instead of addEventListener to avoid stacking listeners
        this.nextButton.onclick = (event) => {
          event.preventDefault();
          this.pageUp();
        };
      }
      this.previousButton = this.shadowRoot.querySelector('#js-pager-previous');
      if (this.previousButton) {
        // FIX: use onclick instead of addEventListener to avoid stacking listeners
        this.previousButton.onclick = (event) => {
          event.preventDefault();
          this.pageDown();
        };
      }
    }
  }

  async executeQuery(query) {
    // POST: with several filters the query gets too long for a GET URL.
    const endpoint = this.getAttribute('sparql-endpoint');
    const response = await fetch(endpoint,
        {
          method: 'POST',
          body: new URLSearchParams({query}),
          headers: {
            'Content-Type': 'application/x-www-form-urlencoded',
            'Accept': 'application/sparql-results+json'
          }
        });

    if (response.ok) {
      const json = await response.json();
      return json;
    } else {
      console.log("Error when getting data.");
      console.log(query);
    }
  }

  async getBesluiten() {
    let query = this.constructQuery();
    if (this.pager) {
      let count = await this.executeQuery(this.countQuery);
      this.maxCount = count.results.bindings[0]['count'].value;
      console.log(this.maxCount);
    }

    let json = await this.executeQuery(this.selectQuery);
    if (json) {
      this.renderResults(json.results.bindings);
    }
  }

  constructQuery() {
    const statussen = this.getAttribute('statussen');
    const bestuurseenheden = this.getAttribute('bestuurseenheden');
    const bestuursorganen = this.getAttribute('bestuursorganen');
    const taxonomy = this.getAttribute('taxonomy') || 'http://stad.gent/id/concepts/decision_making_themes';
    const concepts = this.getAttribute('concepts');
    const wijken = this.getAttribute('wijken');
    const besluittypes = this.getAttribute('besluittypes');
    const titel = this.getAttribute('titel');
    let filterparams = "";
    if (statussen) {
      const statussenArray = statussen.split(",");
      // NOTE: adding query part here, status is not optional when filtering on status
      filterparams +=  `?besluit prov:wasGeneratedBy/besluit:heeftStemming/besluit:gevolg ?status_. \n`;
      filterparams += "VALUES ?status_ { " + statussenArray.map(status => `"${status.trim()}"@nl`).join(" ") + " }";
    } else {
      // TODO: adding query part here, status is ONLY optional when not filtering on status
      filterparams +=  `OPTIONAL { ?besluit prov:wasGeneratedBy/besluit:heeftStemming/besluit:gevolg ?status_ }`;
    }
    if (bestuurseenheden) {
      const bestuurseenhedenArray = bestuurseenheden.split(" ");
      filterparams += "VALUES ?bestuureenheidURI { " + bestuurseenhedenArray.map(bestuurseenheid => `<${bestuurseenheid.trim()}>`).join(" ") + " }";
    }
    if (bestuursorganen) {
      const bestuursorganenArray = bestuursorganen.split(" ");
      filterparams += "VALUES ?bestuursorgaanURI { " + bestuursorganenArray.map(bestuursorgaan => `<${bestuursorgaan.trim()}>`).join(" ") + " }";
    }

    // Besluittype filter: space separated URI's from the BesluitType taxonomy,
    // e.g. https://data.vlaanderen.be/id/concept/BesluitType/e44c535d-4339-4d15-bdbf-d4be6046de2c (Jaarrekening).
    if (besluittypes) {
      const besluittypesArray = besluittypes.split(" ").filter(type => type.trim());
      filterparams += `?besluit a ?besluittype . \n`;
      filterparams += "VALUES ?besluittype { " + besluittypesArray.map(type => `<${type.trim()}>`).join(" ") + " }";
    }

    // Title filter: comma separated alternatives; within one alternative every word must occur in the title.
    // e.g. "meerjarenplan, jaarrekening stad ocmw". Case insensitive.
    if (titel) {
      const alternatives = titel.split(",")
          .map(alternative => alternative.trim().toLowerCase().split(/\s+/).filter(word => word))
          .filter(words => words.length)
          .map(words => "(" + words.map(word => `CONTAINS(LCASE(STR(?title_)), "${this.escapeLiteral(word)}")`).join(" && ") + ")");
      if (alternatives.length) {
        filterparams += `FILTER(${alternatives.join(" || ")})`;
      }
    }

    // Date filter.
    const startdate = this.getAttribute('start');
    const enddate = this.getAttribute('eind');
    if (startdate && enddate) {
      filterparams += `FILTER(?datum_ >= "${startdate}"^^xsd:date && ?datum_ <= "${enddate}"^^xsd:date)`;
    } else if (startdate) {
      filterparams += `FILTER(?datum_ >= "${startdate}"^^xsd:date)`;
    } else if (enddate) {
      filterparams += `FILTER(?datum_ <= "${enddate}"^^xsd:date)`;
    }

    let queryBestuursorgaan = `
        prov:wasGeneratedBy/dct:subject ?agendapunt .

      ?zitting besluit:behandelt ?agendapunt ;
        besluit:geplandeStart ?datum_ ;
        besluit:isGehoudenDoor/mandaat:isTijdspecialisatieVan ?bestuursorgaanURI .`;
    let queryBestuurseenheid = `?bestuursorgaanURI besluit:bestuurt ?bestuureenheidURI.`;
    let queryThema = '';
    if (concepts) {
      const conceptsArray = concepts.split(" ");
      queryThema = `
        ?besluit ext:hasAnnotation ?annotation .
        ?annotation ext:withTaxonomy ?thema ;
                             ext:creationDate ?date ;
                             ext:hasLabel ?label .
        ?label ext:isTaxonomy ?concept .
        VALUES ?thema { <${taxonomy}> }
        VALUES ?concept { ` + conceptsArray.map(concept => `<${concept.trim()}>`).join(" ") + ` }
        FILTER (REGEX(STR(?url_), "/agendapunten/[0-9]"))
        FILTER (!CONTAINS(STR(?orgaan_), "personeel"))
        FILTER (!CONTAINS(STR(?orgaan_), "gemeenteraad"))
      `;
    }

    let queryWijken = '';
    if (wijken) {
      const wijkenArray = wijken.split(" ");
      queryWijken = `
        ?besluit gold:translation/eli:realizes ?work .
        ?wijkAnnotation oa:hasTarget ?work ;
          oa:hasBody ?wijk .
        VALUES ?wijk { ` + wijkenArray.map(wijk => `<${wijk.trim()}>`).join(" ") + ` }
      `;
    }

    // @TODO: remove OPTIONAL {} when eenheden are available.
    let queryOptional = `OPTIONAL {${queryBestuurseenheid}}`;


    // @TODO: remove with query below after Bestuursorgaan has been moved to Zitting iso BehandelingVanAgendapunt
    const endpoint = this.getAttribute('sparql-endpoint');
    if (endpoint.includes("probe")) {
      queryBestuursorgaan = `
        prov:wasGeneratedBy ?behandelingVanAgendapunt .
        ?behandelingVanAgendapunt dct:subject ?agendapunt .
        ?agendapunt ^besluit:behandelt ?zitting .
        ?zitting besluit:isGehoudenDoor ?bestuursorgaanURI ;
          besluit:geplandeStart ?datum_.
      `;
    }

    // One row per besluit: a besluit has several prov:wasDerivedFrom URL's (agendapunt, notulen,
    // besluitenlijst), sometimes several labels or zittingen. Without grouping, pages overlap.
    // ?besluit as tie breaker keeps the order stable between pages.
    let groupbyClause = 'GROUP BY ?besluit';
    let orderbyClause = 'ORDER BY DESC(?zitting_datum) ?besluit';
    let limitClause = `LIMIT ${this.amount}`;
    let offsetClause = `OFFSET ${this.offset}`;

    this.selectQuery = this.getQuery(
        `?besluit
        (SAMPLE(?title_) AS ?title)
        (SAMPLE(?agendapunt) AS ?agendapunt)
        (MAX(?datum_) AS ?zitting_datum)
        (MIN(?orgaan_) AS ?orgaan)
        (SUBSTR(MIN(CONCAT(IF(CONTAINS(STR(?url_), "/agendapunten/"), "0", "1"), STR(?url_))), 2) AS ?url)
        (COALESCE(SAMPLE(?status_), "Onbekend") AS ?status)`,
        queryBestuursorgaan,
        queryThema,
        queryWijken,
        filterparams,
        queryOptional,
        `${groupbyClause} ${orderbyClause}`,
        limitClause,
        offsetClause
    );

    this.countQuery = this.getQuery('(COUNT(DISTINCT(?besluit)) AS ?count)',
        queryBestuursorgaan,
        queryThema,
        queryWijken,
        filterparams,
        queryOptional
    );

    return this.selectQuery;
  }

  // Escape a value for use inside a "..." SPARQL string literal.
  escapeLiteral(value) {
    return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"').replace(/\n/g, '\\n').replace(/\r/g, '\\r');
  }

  getQuery(fields, queryBestuursorgaan, queryThema, queryWijken, filterparams, optionalQuery, orderbyClause='', limitClause='', offsetClause='') {
    return `
      PREFIX dct: <http://purl.org/dc/terms/>
      PREFIX prov: <http://www.w3.org/ns/prov#>
      PREFIX eli: <http://data.europa.eu/eli/ontology#>
      PREFIX besluit: <http://data.vlaanderen.be/ns/besluit#>
      PREFIX skos: <http://www.w3.org/2004/02/skos/core#>
      PREFIX mandaat: <http://data.vlaanderen.be/ns/mandaat#>
      PREFIX ext: <http://mu.semte.ch/vocabularies/ext/>
      PREFIX oa: <http://www.w3.org/ns/oa#>
      PREFIX gold: <http://purl.org/linguistics/gold/>

      SELECT
        ${fields}
      WHERE {
        ?besluit a besluit:Besluit ;
          eli:title_short ?title_ ;
          prov:wasDerivedFrom ?url_ ;
        ${queryBestuursorgaan}

        ?bestuursorgaanURI skos:prefLabel ?orgaanLabel .
        ${queryThema}
        ${queryWijken}
        ${optionalQuery}
        ${filterparams}
        BIND(CONCAT(UCASE(SUBSTR(?orgaanLabel, 1, 1)), SUBSTR(?orgaanLabel, 2)) AS ?orgaan_)
      }
      ${orderbyClause}
      ${limitClause}
      ${offsetClause}
    `;
  }

  getTemplate() {
    const template = `
      <template id="template-besluiten-lijst">
        <link rel="stylesheet" href="https://fonts.googleapis.com/css?family=Fira+Sans:400,600,700">
        <link rel="stylesheet" href="https://stijlgids.stad.gent/v6/css/styleguide.css">
        <link rel="stylesheet" href="https://stijlgids.stad.gent/v6/css/main.css">
        <link rel="stylesheet" href="https://stadgent.github.io/js_widget-besluiten/besluiten-lijst/besluiten-lijst.css">
        <style>
          *::before, *::after {
            font-family: "besluiten-widget-icons", "Fira Sans", sans-serif !important;
          }
        </style>

        <div class="resolutions-list cs--blue">
          <section class="highlight">
            <div class="highlight__inner">
              <slot name="title" class="h3">Recente besluiten</slot>

              <div class="resolutions-list__items js-resolutions-items"></div>

              <div class="pager"></div>

              <slot name="raadpleegomgeving"><a href="https://ebesluitvorming.gent.be/" class="button button-primary">Alle besluiten van Stad Gent</a></slot>
            </div>
          </section>
        </div>
      </template>
    `;

    if (!document.getElementById("template-besluiten-lijst")) {
      // FIX: use appendChild instead of innerHTML += to avoid destroying existing DOM/shadow roots
      const div = document.createElement("div");
      div.innerHTML = template;
      document.body.appendChild(div.firstElementChild);
    }

    return document.getElementById("template-besluiten-lijst").content;
  }

  pageUp() {
    this.offset += this.amount;
    console.log(this.offset);
    this.getBesluiten();
  }

  pageDown() {
    if (this.offset >= this.amount) {
      this.offset -= this.amount;
      console.log(this.offset);
      this.getBesluiten();
    }
  }

  getPager() {
    let previous = '';
    let next = '';
    let currentPage = Math.floor(this.offset / this.amount) + 1;
    let totalPages = Math.ceil(this.maxCount / this.amount);

    if (this.offset >= this.amount) {
      previous = `
        <li class="previous" id="js-pager-previous"><a href="#" class="standalone-link back">
            Vorige
            <span class="visually-hidden">pagina</span></a></li>
      `;
    }

    if (this.offset < this.maxCount - this.amount) {
      next = `
        <li class="next" id="js-pager-next"><a href="#" class="standalone-link">
            Volgende
            <span class="visually-hidden">pagina</span></a></li>
      `;
    }

    return `
    <nav class="pager" aria-labelledby="pagination">
      <h2 id="pagination" class="visually-hidden">Paginatie</h2>
      <ul class="pager__items">
        ${previous}
        <li class="current-page">Pagina ${currentPage} van ${totalPages}</li>
        ${next}
      </ul>
    </nav>
    `;
  }
}

customElements.define('besluiten-lijst', BesluitenLijst);
