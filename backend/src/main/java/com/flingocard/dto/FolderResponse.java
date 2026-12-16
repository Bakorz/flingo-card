package com.flingocard.dto;

import com.flingocard.model.Folder;

public record FolderResponse(long id, String name) {
    public static FolderResponse from(Folder folder) {
        return new FolderResponse(folder.getId(), folder.getName());
    }
}
