package com.flingocard.service;

import java.nio.ByteBuffer;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.HexFormat;
import java.util.stream.LongStream;

/** Identifies the entire card roster independently of result order, search, and assignments. */
final class CardSetVersion {
    private CardSetVersion() {}

    static String of(LongStream ids) {
        try {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] bytes = new byte[Long.BYTES];
            ByteBuffer buffer = ByteBuffer.wrap(bytes);
            ids.sorted().forEachOrdered(id -> {
                buffer.putLong(0, id);
                digest.update(bytes);
            });
            return HexFormat.of().formatHex(digest.digest());
        } catch (NoSuchAlgorithmException impossible) {
            throw new IllegalStateException("SHA-256 unavailable", impossible);
        }
    }
}
