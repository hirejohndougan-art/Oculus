// Reading NDNP and CCS newspaper batches (T-118b1, D-445). The XML below is
// written for these tests in the shape the Library of Congress's NDNP
// technical guidelines give; the paper, its LCCN and its text are invented.
import { describe, expect, it } from "vitest";
import {
  MAX_ALTO_WORDS,
  batchPath,
  batchPathFrom,
  issueDate,
  readAlto,
  readIssueMets,
  readNdnpBatch,
} from "./newspaper-batch.js";

const BATCH = `<?xml version="1.0" encoding="UTF-8"?>
<batch xmlns="http://www.loc.gov/ndnp" name="batch_invented_alpha_ver01" awardee="invented" awardYear="2026">
  <reel reelNumber="00000000001">./00000000001/</reel>
  <issue lccn="sn99999999" issueDate="1925-03-14" editionOrder="01">./sn99999999/00000000001/1925031401/1925031401.xml</issue>
  <issue lccn="sn99999999" issueDate="1925-03-14" editionOrder="02">./sn99999999/00000000001/1925031402/1925031402.xml</issue>
  <issue lccn="sn99999999" issueDate="1925-02-30" editionOrder="01">./sn99999999/x.xml</issue>
  <issue lccn="not an lccn" issueDate="1925-03-21" editionOrder="01">./x.xml</issue>
  <issue lccn="sn99999999" issueDate="1925-03-28" editionOrder="01">../../etc/passwd</issue>
  <issue lccn="sn99999999" issueDate="1925-04-04" editionOrder="x">./y.xml</issue>
</batch>`;

const ISSUE = `<?xml version="1.0" encoding="UTF-8"?>
<mets xmlns="http://www.loc.gov/METS/" xmlns:mods="http://www.loc.gov/mods/v3"
      xmlns:xlink="http://www.w3.org/1999/xlink"
      TYPE="urn:library-of-congress:ndnp:mets:newspaper:issue"
      LABEL="The Invented Gazette (Dickinson, Tex.), 1925-03-14">
  <dmdSec ID="issueModsBib">
    <mdWrap MDTYPE="MODS"><xmlData><mods:mods>
      <mods:relatedItem type="host">
        <mods:identifier type="lccn">sn99999999</mods:identifier>
        <mods:part>
          <mods:detail type="volume"><mods:number>12</mods:number></mods:detail>
          <mods:detail type="issue"><mods:number>30</mods:number></mods:detail>
          <mods:detail type="edition"><mods:number>1</mods:number><mods:caption>Main</mods:caption></mods:detail>
        </mods:part>
      </mods:relatedItem>
      <mods:originInfo><mods:dateIssued encoding="iso8601">1925-03-14</mods:dateIssued></mods:originInfo>
    </mods:mods></xmlData></mdWrap>
  </dmdSec>
  <dmdSec ID="pageModsBib1"><mdWrap MDTYPE="MODS"><xmlData><mods:mods><mods:part>
    <mods:detail type="page number"><mods:number>1</mods:number></mods:detail>
  </mods:part></mods:mods></xmlData></mdWrap></dmdSec>
  <dmdSec ID="pageModsBib2"><mdWrap MDTYPE="MODS"><xmlData><mods:mods><mods:part>
    <mods:detail type="page number"><mods:number>2</mods:number></mods:detail>
  </mods:part></mods:mods></xmlData></mdWrap></dmdSec>
  <fileSec>
    <fileGrp ID="pageFileGrp1">
      <file ID="masterFile1" USE="master"><FLocat LOCTYPE="OTHER" xlink:href="./0001.tif"/></file>
      <file ID="serviceFile1" USE="service"><FLocat LOCTYPE="OTHER" xlink:href="./0001.jp2"/></file>
      <file ID="otherDerivativeFile1" USE="derivative"><FLocat LOCTYPE="OTHER" xlink:href="./0001.pdf"/></file>
      <file ID="ocrFile1" USE="ocr"><FLocat LOCTYPE="OTHER" xlink:href="./0001.xml"/></file>
    </fileGrp>
    <fileGrp ID="pageFileGrp2">
      <file ID="masterFile2" USE="master"><FLocat LOCTYPE="OTHER" xlink:href="./0002.tif"/></file>
      <file ID="ocrFile2" USE="ocr"><FLocat LOCTYPE="OTHER" xlink:href="./0002.xml"/></file>
      <file ID="evil" USE="master"><FLocat LOCTYPE="URL" xlink:href="https://example.com/x.tif"/></file>
    </fileGrp>
  </fileSec>
  <structMap>
    <div TYPE="np:issue" DMDID="issueModsBib">
      <div TYPE="np:page" DMDID="pageModsBib2" ORDER="2"><fptr FILEID="masterFile2"/><fptr FILEID="ocrFile2"/><fptr FILEID="evil"/></div>
      <div TYPE="np:page" DMDID="pageModsBib1" ORDER="1">
        <fptr FILEID="masterFile1"/><fptr FILEID="serviceFile1"/><fptr FILEID="otherDerivativeFile1"/><fptr FILEID="ocrFile1"/>
      </div>
      <div TYPE="np:page" ORDER="3"><fptr FILEID="nothing"/></div>
    </div>
  </structMap>
</mets>`;

const ALTO = `<?xml version="1.0" encoding="UTF-8"?>
<alto xmlns="http://www.loc.gov/standards/alto/ns-v2#">
  <Description><MeasurementUnit>inch1200</MeasurementUnit></Description>
  <Layout><Page ID="P1" WIDTH="21000" HEIGHT="27000" PHYSICAL_IMG_NR="1">
    <PrintSpace>
      <TextBlock ID="B1">
        <TextLine><String CONTENT="INVENTED" HPOS="100" VPOS="200" WIDTH="900" HEIGHT="150"/><SP/><String CONTENT="GAZETTE" HPOS="1100" VPOS="200" WIDTH="800" HEIGHT="150"/></TextLine>
      </TextBlock>
      <ComposedBlock>
        <TextBlock ID="B2">
          <TextLine><String CONTENT="The mill" HPOS="100" VPOS="500" WIDTH="300" HEIGHT="60"/><SP/><String CONTENT="opened" HPOS="450" VPOS="500" WIDTH="200" HEIGHT="60.4"/><HYP CONTENT="-"/></TextLine>
          <TextLine><String CONTENT="today." HPOS="100" VPOS="580" WIDTH="200" HEIGHT="60"/><String CONTENT="off" HPOS="20900" VPOS="580" WIDTH="500" HEIGHT="60"/></TextLine>
        </TextBlock>
      </ComposedBlock>
    </PrintSpace>
  </Page></Layout>
</alto>`;

describe("batch paths", () => {
  it("keeps plain relative paths and nothing that could leave the batch", () => {
    expect(batchPath("./0001.tif")).toBe("0001.tif");
    expect(batchPath("sn1/reel/0001.tif")).toBe("sn1/reel/0001.tif");
    for (const bad of [
      "../x",
      "a/../../x",
      "/etc/passwd",
      "https://example.com/x",
      "file:x",
      "a\\b",
      "a//b",
      "a/./b",
      "a?b",
      "a#b",
      "a%2e%2e",
      "",
      undefined,
      "x".repeat(1001),
      "a\u0000b",
    ]) {
      expect(batchPath(bad), String(bad)).toBeUndefined();
    }
  });

  it("takes a path relative to its file's folder", () => {
    expect(batchPathFrom("sn1/reel/1925031401/1925031401.xml", "./0001.tif")).toBe(
      "sn1/reel/1925031401/0001.tif",
    );
    expect(batchPathFrom("batch.xml", "./sn1/x.xml")).toBe("sn1/x.xml");
    expect(batchPathFrom("sn1/x.xml", "../y.xml")).toBeUndefined();
  });
});

describe("issueDate", () => {
  it("is a real day as YYYY-MM-DD", () => {
    expect(issueDate("1925-03-14")).toBe("1925-03-14");
    expect(issueDate(" 1924-02-29 ")).toBe("1924-02-29");
    for (const bad of [
      "1925-02-29",
      "1925-13-01",
      "1925-03",
      "0000-01-01",
      "25-03-14",
      undefined,
    ]) {
      expect(issueDate(bad), String(bad)).toBeUndefined();
    }
  });
});

describe("readNdnpBatch", () => {
  it("lists the usable issues, each with a path inside the batch", () => {
    const read = readNdnpBatch(BATCH, "batch_invented/data/batch.xml");
    expect(read.name).toBe("batch_invented_alpha_ver01");
    expect(read.issues).toEqual([
      {
        lccn: "sn99999999",
        date: "1925-03-14",
        edition: 1,
        mets: "batch_invented/data/sn99999999/00000000001/1925031401/1925031401.xml",
      },
      {
        lccn: "sn99999999",
        date: "1925-03-14",
        edition: 2,
        mets: "batch_invented/data/sn99999999/00000000001/1925031402/1925031402.xml",
      },
    ]);
    expect(read.problems.map((p) => p.code)).toEqual([
      "bad_date",
      "bad_lccn",
      "bad_path",
      "bad_edition",
    ]);
  });

  it("refuses what isn't a batch, or isn't safe XML", () => {
    expect(readNdnpBatch("<mets/>").problems.map((p) => p.code)).toEqual(["not_a_batch"]);
    const entity = `<!DOCTYPE batch [<!ENTITY x "y">]><batch xmlns="http://www.loc.gov/ndnp">&x;</batch>`;
    const read = readNdnpBatch(entity);
    expect(read.issues).toEqual([]);
    expect(read.problems.length).toBeGreaterThan(0);
  });
});

describe("readIssueMets", () => {
  it("reads the issue's date, volume, number and edition, and its pages in order", () => {
    const read = readIssueMets(ISSUE, "sn99999999/00000000001/1925031401/1925031401.xml");
    const dir = "sn99999999/00000000001/1925031401";
    expect(read).toMatchObject({
      lccn: "sn99999999",
      date: "1925-03-14",
      volume: "12",
      issueNumber: "30",
      edition: "Main",
      editionOrder: 1,
      label: "The Invented Gazette (Dickinson, Tex.), 1925-03-14",
    });
    expect(read.pages).toEqual([
      {
        sequence: 1,
        number: "1",
        master: `${dir}/0001.tif`,
        service: `${dir}/0001.jp2`,
        pdf: `${dir}/0001.pdf`,
        alto: `${dir}/0001.xml`,
      },
      { sequence: 2, number: "2", master: `${dir}/0002.tif`, alto: `${dir}/0002.xml` },
    ]);
    expect(read.problems.map((p) => p.code)).toEqual(["bad_path", "page_without_image"]);
  });

  it("says when the issue has no date or no pages, and refuses what isn't METS", () => {
    const bare = readIssueMets(
      `<mets xmlns="http://www.loc.gov/METS/"><structMap><div TYPE="np:issue"/></structMap></mets>`,
      "x.xml",
    );
    expect(bare.pages).toEqual([]);
    expect(bare.problems.map((p) => p.code)).toEqual(["bad_date", "no_pages"]);
    expect(readIssueMets("<alto/>", "x.xml").problems.map((p) => p.code)).toEqual(["not_mets"]);
  });
});

describe("readAlto", () => {
  it("reads blocks and lines as page text, and each word's box inside the page", () => {
    const read = readAlto(ALTO);
    expect(read.text).toBe("INVENTED GAZETTE\n\nThe mill opened-\ntoday. off");
    expect(read.words).toEqual({
      width: 21000,
      height: 27000,
      boxes: [
        "100 200 900 150 INVENTED",
        "1100 200 800 150 GAZETTE",
        "100 500 300 60 Themill",
        "450 500 200 60 opened",
        "100 580 200 60 today.",
      ].join("\n"),
    });
    expect(read.problems).toEqual([]);
  });

  it("keeps the text but no boxes for a page without a size", () => {
    const read = readAlto(
      `<alto><Layout><Page><PrintSpace><TextBlock><TextLine><String CONTENT="Mill" HPOS="1" VPOS="1" WIDTH="2" HEIGHT="2"/></TextLine></TextBlock></PrintSpace></Page></Layout></alto>`,
    );
    expect(read.text).toBe("Mill");
    expect(read.words).toBeUndefined();
    expect(read.problems.map((p) => p.code)).toEqual(["no_page_size"]);
  });

  it("keeps at most the word limit's boxes, and refuses what isn't ALTO", () => {
    const strings = Array.from(
      { length: MAX_ALTO_WORDS + 5 },
      () => `<String CONTENT="a" HPOS="1" VPOS="1" WIDTH="1" HEIGHT="1"/>`,
    ).join("");
    const read = readAlto(
      `<alto><Layout><Page WIDTH="10" HEIGHT="10"><TextBlock><TextLine>${strings}</TextLine></TextBlock></Page></Layout></alto>`,
    );
    expect(read.words?.boxes.split("\n")).toHaveLength(MAX_ALTO_WORDS);
    expect(readAlto("<mets/>").problems.map((p) => p.code)).toEqual(["not_alto"]);
  });
});

describe("a batch from CCS's software (S-1816)", () => {
  it("reads its file://./ addresses as paths in the batch, and no other file address", () => {
    expect(batchPath("file://./images/0001.tif")).toBe("images/0001.tif");
    expect(batchPath("file://./../secret.tif")).toBeUndefined();
    expect(batchPath("file://.//etc/passwd")).toBeUndefined();
    expect(batchPath("file:///etc/passwd")).toBeUndefined();
    expect(batchPath("file://host/x.tif")).toBeUndefined();
  });

  it("never takes a thumbnail for the page's picture", () => {
    const read = readIssueMets(
      `<mets xmlns="http://www.loc.gov/METS/" xmlns:xlink="http://www.w3.org/1999/xlink">
        <fileSec>
          <fileGrp USE="Thumbnails"><file ID="T1" MIMETYPE="image/jpeg"><FLocat LOCTYPE="URL" xlink:href="file://./thumbs/1.jpg"/></file></fileGrp>
          <fileGrp USE="Images"><file ID="I1" MIMETYPE="image/tiff"><FLocat LOCTYPE="URL" xlink:href="file://./images/1.tif"/></file></fileGrp>
        </fileSec>
        <structMap><div TYPE="Newspaper"><div TYPE="PAGE" ORDER="1"><fptr FILEID="T1"/><fptr FILEID="I1"/></div></div></structMap>
      </mets>`,
      "issue/mets.xml",
    );
    expect(read.pages).toEqual([{ sequence: 1, master: "issue/images/1.tif" }]);
  });
});
