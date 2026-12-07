// The MARCXML check for the tests (T-135a, D-291). The Library of
// Congress's MARC 21 slim schema couldn't be fetched into this repository
// from the build sandbox (S-237 vendors it), so this is Oculus's own XSD,
// written from that schema's published rules: the namespace, one leader of
// 24 characters in its pattern, control fields 001 to 009, data fields with
// three-character tags, one-character indicators and subfield codes, in
// that order. Run with libxml2 as WebAssembly (`xmllint-wasm`, tests only).
import { validateXML } from "xmllint-wasm";

export const MARC_SLIM_RULES_XSD = `<?xml version="1.0" encoding="UTF-8"?>
<xsd:schema xmlns:xsd="http://www.w3.org/2001/XMLSchema"
  xmlns="http://www.loc.gov/MARC21/slim"
  targetNamespace="http://www.loc.gov/MARC21/slim"
  elementFormDefault="qualified" attributeFormDefault="unqualified">
  <xsd:element name="record" type="recordType" nillable="true"/>
  <xsd:element name="collection" type="collectionType" nillable="true"/>
  <xsd:complexType name="collectionType">
    <xsd:sequence minOccurs="0" maxOccurs="unbounded">
      <xsd:element ref="record"/>
    </xsd:sequence>
    <xsd:attribute name="id" type="idDataType" use="optional"/>
  </xsd:complexType>
  <xsd:complexType name="recordType">
    <xsd:sequence>
      <xsd:element name="leader" type="leaderFieldType"/>
      <xsd:element name="controlfield" type="controlFieldType" minOccurs="0" maxOccurs="unbounded"/>
      <xsd:element name="datafield" type="dataFieldType" minOccurs="0" maxOccurs="unbounded"/>
    </xsd:sequence>
    <xsd:attribute name="type" type="recordTypeType" use="optional"/>
    <xsd:attribute name="id" type="idDataType" use="optional"/>
  </xsd:complexType>
  <xsd:simpleType name="recordTypeType">
    <xsd:restriction base="xsd:NMTOKEN">
      <xsd:enumeration value="Bibliographic"/>
      <xsd:enumeration value="Authority"/>
      <xsd:enumeration value="Holdings"/>
      <xsd:enumeration value="Classification"/>
      <xsd:enumeration value="Community"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:complexType name="leaderFieldType">
    <xsd:simpleContent>
      <xsd:extension base="leaderDataType">
        <xsd:attribute name="id" type="idDataType" use="optional"/>
      </xsd:extension>
    </xsd:simpleContent>
  </xsd:complexType>
  <xsd:simpleType name="leaderDataType">
    <xsd:restriction base="xsd:string">
      <xsd:whiteSpace value="preserve"/>
      <xsd:pattern value="[\\d ]{5}[\\dA-Za-z ]{1}[\\dA-Za-z]{1}[\\dA-Za-z ]{3}(2| )(2| )[\\d ]{5}[\\dA-Za-z ]{3}(4500|    )"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:complexType name="controlFieldType">
    <xsd:simpleContent>
      <xsd:extension base="idDataType2">
        <xsd:attribute name="id" type="idDataType" use="optional"/>
        <xsd:attribute name="tag" type="controltagDataType" use="required"/>
      </xsd:extension>
    </xsd:simpleContent>
  </xsd:complexType>
  <xsd:simpleType name="idDataType2">
    <xsd:restriction base="xsd:string">
      <xsd:whiteSpace value="preserve"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:simpleType name="controltagDataType">
    <xsd:restriction base="xsd:string">
      <xsd:whiteSpace value="preserve"/>
      <xsd:pattern value="00[1-9A-Za-z]{1}"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:complexType name="dataFieldType">
    <xsd:sequence maxOccurs="unbounded">
      <xsd:element name="subfield" type="subfieldatafieldType"/>
    </xsd:sequence>
    <xsd:attribute name="id" type="idDataType" use="optional"/>
    <xsd:attribute name="tag" type="tagDataType" use="required"/>
    <xsd:attribute name="ind1" type="indicatorDataType" use="required"/>
    <xsd:attribute name="ind2" type="indicatorDataType" use="required"/>
  </xsd:complexType>
  <xsd:simpleType name="tagDataType">
    <xsd:restriction base="xsd:string">
      <xsd:whiteSpace value="preserve"/>
      <xsd:pattern value="(0([1-9A-Z][0-9A-Z])|0([1-9a-z][0-9a-z]))|(([1-9A-Z][0-9A-Z]{2})|([1-9a-z][0-9a-z]{2}))"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:simpleType name="indicatorDataType">
    <xsd:restriction base="xsd:string">
      <xsd:whiteSpace value="preserve"/>
      <xsd:pattern value="[\\da-z ]{1}"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:complexType name="subfieldatafieldType">
    <xsd:simpleContent>
      <xsd:extension base="idDataType2">
        <xsd:attribute name="id" type="idDataType" use="optional"/>
        <xsd:attribute name="code" type="subfieldcodeDataType" use="required"/>
      </xsd:extension>
    </xsd:simpleContent>
  </xsd:complexType>
  <xsd:simpleType name="subfieldcodeDataType">
    <xsd:restriction base="xsd:string">
      <xsd:whiteSpace value="preserve"/>
      <xsd:pattern value="[\\dA-Za-z]{1}"/>
    </xsd:restriction>
  </xsd:simpleType>
  <xsd:simpleType name="idDataType">
    <xsd:restriction base="xsd:ID"/>
  </xsd:simpleType>
</xsd:schema>
`;

/** What the slim rules say is wrong with each file; none when every file is valid. */
export async function marcXmlSchemaProblems(files: readonly string[]): Promise<string[]> {
  const problems: string[] = [];
  for (const [i, xml] of files.entries()) {
    const result = await validateXML({
      xml: [{ fileName: "marc.xml", contents: xml }],
      schema: [{ fileName: "MARC21slim-rules.xsd", contents: MARC_SLIM_RULES_XSD }],
    });
    if (result.valid) continue;
    const said = result.errors.map((e) => e.message.trim()).filter((m) => m !== "");
    for (const message of said.length > 0 ? said : [result.rawOutput.trim() || "not valid"]) {
      problems.push(`file ${String(i + 1)}: ${message}`);
    }
  }
  return problems;
}
