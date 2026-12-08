import ts from "typescript"; import {readFileSync} from "node:fs";
for (const f of process.argv.slice(2)) {
  const src=readFileSync(f,"utf8"); const file=ts.createSourceFile(f,src,ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
  const L=/\p{L}/u; const out=[];
  const pos=n=>file.getLineAndCharacterOfPosition(n.getStart()).line+1;
  const v=n=>{
    if(ts.isJsxText(n)&&L.test(n.text.replace(/&[a-z]+;|&#x?[0-9a-f]+;/gi,"")))out.push(pos(n)+" TEXT "+JSON.stringify(n.text.trim()));
    if(ts.isJsxExpression(n)&&n.expression&&ts.isJsxElement(n.parent)){const w=e=>{if(ts.isParenthesizedExpression(e))return w(e.expression);if(ts.isStringLiteral(e)||ts.isNoSubstitutionTemplateLiteral(e)){if(L.test(e.text))out.push(pos(e)+" EXPR "+JSON.stringify(e.text))}else if(ts.isTemplateExpression(e)){out.push(pos(e)+" TPL "+e.getText(file))}else if(ts.isConditionalExpression(e)){w(e.whenTrue);w(e.whenFalse)}else if(ts.isBinaryExpression(e)){w(e.left);w(e.right)}};w(n.expression)}
    if(ts.isJsxAttribute(n)&&["label","aria-label","title","placeholder","alt","help","lead","text","heading"].includes(n.name.getText(file))&&n.initializer){const i=n.initializer;const l=ts.isStringLiteral(i)?i:(ts.isJsxExpression(i)&&i.expression&&(ts.isStringLiteral(i.expression)||ts.isNoSubstitutionTemplateLiteral(i.expression))?i.expression:undefined);if(l&&L.test(l.text))out.push(pos(n)+" ATTR "+n.name.getText(file)+"="+JSON.stringify(l.text))}
    ts.forEachChild(n,v)};
  v(file); console.log("== "+f+" ("+out.length+")"); console.log(out.join("\n"));
}
