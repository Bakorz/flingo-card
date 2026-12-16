package com.flingocard.service;

public class NameConflictException extends RuntimeException {
    private final String fieldMessage;

    public NameConflictException(String fieldMessage) {
        super(fieldMessage);
        this.fieldMessage = fieldMessage;
    }

    public String fieldMessage() {
        return fieldMessage;
    }
}
