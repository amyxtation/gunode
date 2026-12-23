<?php

namespace App\Services;

/**
 * Pure-PHP SNMPv2c UDP Client (RFC 1905 / ASN.1 BER).
 * Works natively on Windows and Linux without requiring php-snmp or net-snmp binaries.
 */
class SnmpV2cClient
{
    private int $requestCounter = 1;

    /**
     * Perform SNMPv2c GetRequest for one or more OIDs.
     *
     * @param  array<int, string>  $oids
     * @return array<string, mixed>|null Null on timeout / unreachable
     */
    public function get(
        string $host,
        string $community,
        array $oids,
        int $port = 161,
        float $timeoutSec = 1.5
    ): ?array {
        $reqId = $this->nextRequestId();
        $packet = $this->buildGetPacket($community, $reqId, 0xA0, $oids);
        $raw = $this->udpExchange($host, $port, $packet, $timeoutSec);
        if ($raw === null) {
            return null;
        }

        return $this->parseResponseVarBinds($raw);
    }

    /**
     * Perform SNMPv2c Walk (GetBulkRequest with GetNext fallback) under a base OID subtree.
     *
     * @return array<string, mixed>|null Null if first request times out
     */
    public function walk(
        string $host,
        string $community,
        string $baseOid,
        int $port = 161,
        float $timeoutSec = 1.5,
        int $maxEntries = 128
    ): ?array {
        $basePrefix = ltrim($baseOid, '.');
        $currentOid = $basePrefix;
        $results = [];
        $iterations = 0;
        $maxIterations = 24;

        while (count($results) < $maxEntries && $iterations < $maxIterations) {
            $iterations++;
            $reqId = $this->nextRequestId();
            $packet = $this->buildGetBulkPacket($community, $reqId, $currentOid, 16);
            $raw = $this->udpExchange($host, $port, $packet, $timeoutSec);

            if ($raw === null) {
                return $iterations === 1 ? null : $results;
            }

            $varBinds = $this->parseResponseVarBinds($raw);
            if ($varBinds === null || empty($varBinds)) {
                break;
            }

            $progressed = false;
            foreach ($varBinds as $oid => $value) {
                $cleanOid = ltrim($oid, '.');
                if ($cleanOid === $currentOid) {
                    continue;
                }
                // Stop once we leave the requested subtree or hit EndOfMibView
                if (
                    $value === '__END_OF_MIB__' ||
                    ! str_starts_with($cleanOid, $basePrefix.'.')
                ) {
                    return $results;
                }
                if ($value !== '__NO_SUCH__') {
                    $results[$cleanOid] = $value;
                }
                $currentOid = $cleanOid;
                $progressed = true;

                if (count($results) >= $maxEntries) {
                    break;
                }
            }

            if (! $progressed) {
                break;
            }
        }

        return $results;
    }

    private function nextRequestId(): int
    {
        $this->requestCounter = ($this->requestCounter % 2147483000) + 1;

        return $this->requestCounter;
    }

    private function udpExchange(string $host, int $port, string $packet, float $timeoutSec): ?string
    {
        $sec = (int) floor($timeoutSec);
        $usec = (int) round(($timeoutSec - $sec) * 1_000_000);

        $socket = @stream_socket_client("udp://{$host}:{$port}", $errno, $errstr, max(1, $sec));
        if (! $socket) {
            return null;
        }

        try {
            stream_set_timeout($socket, $sec, $usec);
            $written = @fwrite($socket, $packet);
            if ($written === false) {
                return null;
            }

            $response = @fread($socket, 65535);
            if ($response === false || $response === '') {
                return null;
            }

            return $response;
        } finally {
            @fclose($socket);
        }
    }

    /**
     * @param  array<int, string>  $oids
     */
    private function buildGetPacket(string $community, int $reqId, int $pduTag, array $oids): string
    {
        $varBindList = '';
        foreach ($oids as $oid) {
            $varBindList .= $this->encodeSequence($this->encodeOid($oid)."\x05\x00");
        }

        $pduBody = $this->encodeInteger($reqId)
            .$this->encodeInteger(0) // error-status
            .$this->encodeInteger(0) // error-index
            .$this->encodeSequence($varBindList);

        $pdu = chr($pduTag).$this->encodeLength(strlen($pduBody)).$pduBody;

        $msgBody = $this->encodeInteger(1) // version 1 = SNMPv2c
            .$this->encodeOctetString($community)
            .$pdu;

        return $this->encodeSequence($msgBody);
    }

    private function buildGetBulkPacket(string $community, int $reqId, string $oid, int $maxRepetitions): string
    {
        $varBindList = $this->encodeSequence($this->encodeOid($oid)."\x05\x00");

        $pduBody = $this->encodeInteger($reqId)
            .$this->encodeInteger(0) // non-repeaters
            .$this->encodeInteger($maxRepetitions) // max-repetitions
            .$this->encodeSequence($varBindList);

        $pdu = "\xA5".$this->encodeLength(strlen($pduBody)).$pduBody;

        $msgBody = $this->encodeInteger(1) // SNMPv2c
            .$this->encodeOctetString($community)
            .$pdu;

        return $this->encodeSequence($msgBody);
    }

    private function encodeLength(int $len): string
    {
        if ($len < 128) {
            return chr($len);
        }
        $bytes = '';
        while ($len > 0) {
            $bytes = chr($len & 0xFF).$bytes;
            $len >>= 8;
        }

        return chr(0x80 | strlen($bytes)).$bytes;
    }

    private function encodeSequence(string $content): string
    {
        return "\x30".$this->encodeLength(strlen($content)).$content;
    }

    private function encodeInteger(int $val): string
    {
        if ($val === 0) {
            return "\x02\x01\x00";
        }
        $bytes = '';
        $tmp = $val;
        while ($tmp > 0) {
            $bytes = chr($tmp & 0xFF).$bytes;
            $tmp >>= 8;
        }
        if ((ord($bytes[0]) & 0x80) !== 0) {
            $bytes = "\x00".$bytes;
        }

        return "\x02".$this->encodeLength(strlen($bytes)).$bytes;
    }

    private function encodeOctetString(string $str): string
    {
        return "\x04".$this->encodeLength(strlen($str)).$str;
    }

    private function encodeOid(string $oid): string
    {
        $parts = array_map('intval', explode('.', ltrim($oid, '.')));
        if (count($parts) < 2) {
            return "\x06\x00";
        }
        $encoded = chr($parts[0] * 40 + $parts[1]);
        for ($i = 2; $i < count($parts); $i++) {
            $val = $parts[$i];
            if ($val < 128) {
                $encoded .= chr($val);
            } else {
                $sub = chr($val & 0x7F);
                $val >>= 7;
                while ($val > 0) {
                    $sub = chr(($val & 0x7F) | 0x80).$sub;
                    $val >>= 7;
                }
                $encoded .= $sub;
            }
        }

        return "\x06".$this->encodeLength(strlen($encoded)).$encoded;
    }

    /**
     * @return array<string, mixed>|null
     */
    private function parseResponseVarBinds(string $raw): ?array
    {
        $offset = 0;
        $msg = $this->readTlv($raw, $offset);
        if (! $msg || $msg['tag'] !== 0x30) {
            return null;
        }

        $inner = $msg['value'];
        $pos = 0;
        // version, community, PDU
        $this->readTlv($inner, $pos);
        $this->readTlv($inner, $pos);
        $pdu = $this->readTlv($inner, $pos);
        if (! $pdu || $pdu['tag'] !== 0xA2) {
            return null;
        }

        $pduInner = $pdu['value'];
        $pPos = 0;
        $this->readTlv($pduInner, $pPos); // request-id
        $errStatus = $this->readTlv($pduInner, $pPos); // error-status
        $this->readTlv($pduInner, $pPos); // error-index
        $vbList = $this->readTlv($pduInner, $pPos);

        if (! $vbList || $vbList['tag'] !== 0x30) {
            return null;
        }

        // Non-zero error-status (except noSuchName on end of walk)
        if ($errStatus && $this->decodeSignedInt($errStatus['value']) > 0) {
            return [];
        }

        $results = [];
        $vPos = 0;
        $vbBytes = $vbList['value'];
        $vbLen = strlen($vbBytes);

        while ($vPos < $vbLen) {
            $vb = $this->readTlv($vbBytes, $vPos);
            if (! $vb || $vb['tag'] !== 0x30) {
                break;
            }
            $entryPos = 0;
            $oidTlv = $this->readTlv($vb['value'], $entryPos);
            $valTlv = $this->readTlv($vb['value'], $entryPos);
            if (! $oidTlv || $oidTlv['tag'] !== 0x06 || ! $valTlv) {
                continue;
            }

            $oidStr = $this->decodeOid($oidTlv['value']);
            $results[$oidStr] = $this->decodeValue($valTlv['tag'], $valTlv['value']);
        }

        return $results;
    }

    /**
     * @return array{tag: int, value: string}|null
     */
    private function readTlv(string $data, int &$offset): ?array
    {
        $len = strlen($data);
        if ($offset + 2 > $len) {
            return null;
        }
        $tag = ord($data[$offset++]);
        $firstLen = ord($data[$offset++]);

        if ($firstLen < 128) {
            $valLen = $firstLen;
        } else {
            $numBytes = $firstLen & 0x7F;
            if ($numBytes === 0 || $offset + $numBytes > $len) {
                return null;
            }
            $valLen = 0;
            for ($i = 0; $i < $numBytes; $i++) {
                $valLen = ($valLen << 8) | ord($data[$offset++]);
            }
        }

        if ($offset + $valLen > $len) {
            return null;
        }

        $value = substr($data, $offset, $valLen);
        $offset += $valLen;

        return ['tag' => $tag, 'value' => $value];
    }

    private function decodeOid(string $bytes): string
    {
        $len = strlen($bytes);
        if ($len === 0) {
            return '';
        }
        $first = ord($bytes[0]);
        $parts = [intdiv($first, 40), $first % 40];
        $val = 0;
        for ($i = 1; $i < $len; $i++) {
            $b = ord($bytes[$i]);
            $val = ($val << 7) | ($b & 0x7F);
            if (($b & 0x80) === 0) {
                $parts[] = $val;
                $val = 0;
            }
        }

        return implode('.', $parts);
    }

    private function decodeValue(int $tag, string $bytes): mixed
    {
        return match ($tag) {
            0x02 => $this->decodeSignedInt($bytes), // INTEGER
            0x04 => $bytes, // OCTET STRING
            0x05 => null, // NULL
            0x06 => $this->decodeOid($bytes), // OID
            0x40 => strlen($bytes) === 4 // IPAddress
                ? sprintf('%d.%d.%d.%d', ord($bytes[0]), ord($bytes[1]), ord($bytes[2]), ord($bytes[3]))
                : '',
            0x41, 0x42, 0x43 => $this->decodeUnsignedInt($bytes), // Counter32, Gauge32, TimeTicks
            0x46 => $this->decodeUnsignedBigIntString($bytes), // Counter64
            0x80, 0x81 => '__NO_SUCH__',
            0x82 => '__END_OF_MIB__',
            default => $bytes,
        };
    }

    private function decodeSignedInt(string $bytes): int
    {
        $len = strlen($bytes);
        if ($len === 0) {
            return 0;
        }
        $isNegative = (ord($bytes[0]) & 0x80) !== 0;
        $val = $isNegative ? -1 : 0;
        for ($i = 0; $i < $len; $i++) {
            $val = ($val << 8) | ord($bytes[$i]);
        }

        return $val;
    }

    private function decodeUnsignedInt(string $bytes): int
    {
        $val = 0;
        $len = strlen($bytes);
        for ($i = 0; $i < $len; $i++) {
            $val = ($val << 8) | ord($bytes[$i]);
        }

        return $val;
    }

    /**
     * Decode unsigned 64-bit integer into a decimal numeric string safely.
     */
    private function decodeUnsignedBigIntString(string $bytes): string
    {
        $bytes = ltrim($bytes, "\x00");
        if ($bytes === '') {
            return '0';
        }
        // PHP 64-bit signed int safely holds values up to ~9.22e18 (7 bytes or <0x80 on 8th byte)
        if (strlen($bytes) < 8 || (strlen($bytes) === 8 && ord($bytes[0]) < 0x80)) {
            return (string) $this->decodeUnsignedInt($bytes);
        }

        // Big-endian byte array to decimal string without requiring bcmath/gmp
        $dec = '0';
        $len = strlen($bytes);
        for ($i = 0; $i < $len; $i++) {
            $carry = ord($bytes[$i]);
            $next = '';
            for ($j = strlen($dec) - 1; $j >= 0; $j--) {
                $prod = ((int) $dec[$j]) * 256 + $carry;
                $next = ($prod % 10).$next;
                $carry = intdiv($prod, 10);
            }
            while ($carry > 0) {
                $next = ($carry % 10).$next;
                $carry = intdiv($carry, 10);
            }
            $dec = ltrim($next, '0') ?: '0';
        }

        return $dec;
    }
}
