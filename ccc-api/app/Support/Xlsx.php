<?php

namespace App\Support;

use DOMDocument;
use DOMElement;
use RuntimeException;
use ZipArchive;

/**
 * Minimal .xlsx reader: cell values only, no styles.
 * SFA exports carry style sheets that some libraries refuse, so this reads the XML directly.
 */
class Xlsx
{
    private const NS = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';
    private const REL_NS = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';

    /** @return array<string, array<int, array<int, string>>> sheet name => rows */
    public static function read(string $path): array
    {
        $zip = new ZipArchive();
        if ($zip->open($path) !== true) {
            throw new RuntimeException('The workbook could not be opened.');
        }
        $shared = [];
        if (($xml = $zip->getFromName('xl/sharedStrings.xml')) !== false) {
            foreach (self::dom($xml)->getElementsByTagNameNS(self::NS, 'si') as $si) {
                $shared[] = self::text($si);
            }
        }
        $targets = [];
        foreach (self::dom((string) $zip->getFromName('xl/_rels/workbook.xml.rels'))->getElementsByTagName('Relationship') as $rel) {
            $targets[$rel->getAttribute('Id')] = $rel->getAttribute('Target');
        }
        $out = [];
        foreach (self::dom((string) $zip->getFromName('xl/workbook.xml'))->getElementsByTagNameNS(self::NS, 'sheet') as $sheet) {
            $target = ltrim($targets[$sheet->getAttributeNS(self::REL_NS, 'id')] ?? '', '/');
            $file = str_starts_with($target, 'xl/') ? $target : 'xl/'.$target;
            $data = $zip->getFromName($file);
            if ($data === false) {
                continue;
            }
            $rows = [];
            foreach (self::dom($data)->getElementsByTagNameNS(self::NS, 'row') as $row) {
                $vals = [];
                foreach ($row->childNodes as $c) {
                    if (! $c instanceof DOMElement || $c->localName !== 'c') {
                        continue;
                    }
                    if (! preg_match('/^[A-Z]+/', $c->getAttribute('r'), $m)) {
                        continue;
                    }
                    $col = 0;
                    foreach (str_split($m[0]) as $ch) {
                        $col = $col * 26 + ord($ch) - 64;
                    }
                    $type = $c->getAttribute('t');
                    $v = $c->getElementsByTagNameNS(self::NS, 'v')->item(0);
                    if ($type === 's') {
                        $val = $v ? ($shared[(int) $v->textContent] ?? '') : '';
                    } elseif ($type === 'inlineStr') {
                        $val = self::text($c);
                    } else {
                        $val = $v ? $v->textContent : '';
                    }
                    $vals[$col - 1] = $val;
                }
                if ($vals) {
                    $max = max(array_keys($vals));
                    $rows[] = array_map(fn ($i) => $vals[$i] ?? '', range(0, $max));
                }
            }
            $out[$sheet->getAttribute('name')] = $rows;
        }
        $zip->close();

        return $out;
    }

    private static function dom(string $xml): DOMDocument
    {
        $d = new DOMDocument();
        $d->loadXML($xml, LIBXML_NONET | LIBXML_COMPACT | LIBXML_PARSEHUGE);

        return $d;
    }

    private static function text(DOMElement $node): string
    {
        $s = '';
        foreach ($node->getElementsByTagNameNS(self::NS, 't') as $t) {
            $s .= $t->textContent;
        }

        return $s;
    }

    /** Excel serial numbers or text -> 'Y-m-d H:i:s'. */
    public static function asDateText(?string $value): string
    {
        $s = trim((string) $value);
        if (is_numeric($s) && (float) $s > 20000 && (float) $s < 80000) {
            return gmdate('Y-m-d H:i:s', (int) round(((float) $s - 25569) * 86400));
        }

        return $s;
    }
}
