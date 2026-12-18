// Copyright (c) 2025 hotflow2024
// Licensed under AGPL-3.0-or-later. See LICENSE for details.
// Commercial licensing available. See COMMERCIAL_LICENSE.md.
"use client";

/**
 * Character Card Component
 * Displays character info with drag support for AI Director
 */

import { useRef, useState, type MouseEvent } from "react";
import { type Character, useCharacterLibraryStore } from "@/stores/library/character-library-store";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from "@/components/ui/context-menu";
import { 
  Trash2, 
  Edit3, 
  Check, 
  X, 
  GripVertical,
  User,
  Image as ImageIcon,
  Shirt,
  Copy,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { WardrobeModal } from "./wardrobe-modal";
import { LocalImage } from "@/components/ui/local-image";
import { ResolutionBadge } from "@/components/ui/image-resolution-badge";

const PREVIEW_LABELS = { front: "正面", side: "侧面", back: "背面", "three-quarter": "四分之三" };

interface CharacterCardProps {
  character: Character;
  isSelected: boolean;
  onSelect: () => void;
  onDelete: () => void;
}

export function CharacterCard({ 
  character, 
  isSelected, 
  onSelect, 
  onDelete 
}: CharacterCardProps) {
  const { updateCharacter } = useCharacterLibraryStore();
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState(character.name);
  const [showWardrobe, setShowWardrobe] = useState(false);
  const selectButtonRef = useRef<HTMLButtonElement>(null);

  const handlePreviewSelect = (event: MouseEvent<HTMLButtonElement>) => {
    if (event.detail === 0) selectButtonRef.current?.focus();
    onSelect();
  };

  const handleSaveName = () => {
    if (editName.trim() && editName.trim() !== character.name) {
      updateCharacter(character.id, { name: editName.trim() });
    } else {
      setEditName(character.name);
    }
    setIsEditing(false);
  };

  const handleCancelEdit = () => {
    setEditName(character.name);
    setIsEditing(false);
  };

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Enter") {
      handleSaveName();
    } else if (e.key === "Escape") {
      handleCancelEdit();
    }
  };

  // Handle drag start for AI Director
  const handleDragStart = (e: React.DragEvent) => {
    e.dataTransfer.setData("application/json", JSON.stringify({
      type: "character",
      characterId: character.id,
      characterName: character.name,
      visualTraits: character.visualTraits,
      thumbnailUrl: character.thumbnailUrl,
    }));
    e.dataTransfer.effectAllowed = "copy";
  };

  const viewCount = character.views.length;
  const variationCount = character.variations?.length || 0;

  const handleStartRename = () => {
    setEditName(character.name);
    setIsEditing(true);
  };

  const handleCopyName = () => {
    navigator.clipboard.writeText(character.name);
  };

  return (
    <>
    <WardrobeModal 
      character={character} 
      open={showWardrobe} 
      onOpenChange={setShowWardrobe} 
    />
    <ContextMenu>
      <ContextMenuTrigger asChild>
        <div
          className={cn(
            "relative isolate p-3 rounded-lg border transition-all",
            "hover:border-primary/40 hover:bg-muted/30",
            isSelected ? "border-primary bg-primary/8 ring-1 ring-primary/30" : "border-border/60 bg-card/60",
          )}
          draggable
          onDragStart={handleDragStart}
        >
      <button
        ref={selectButtonRef}
        type="button"
        aria-pressed={isSelected}
        aria-label={`选择角色 ${character.name}`}
        className="absolute inset-0 cursor-pointer rounded-lg focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset"
        onClick={onSelect}
      />
      <div className="pointer-events-none relative flex items-start gap-3">
        {/* Drag handle */}
        <div className="pt-1 cursor-grab active:cursor-grabbing text-muted-foreground">
          <GripVertical className="h-4 w-4" />
        </div>

        {/* Thumbnail */}
        <div className="w-12 h-12 rounded-lg bg-muted flex items-center justify-center overflow-hidden flex-shrink-0 border border-border/50 ring-1 ring-border/30">
          {character.thumbnailUrl ? (
            <LocalImage 
              src={character.thumbnailUrl} 
              alt={character.name}
              className="w-full h-full object-cover"
            />
          ) : (
            <User className="w-6 h-6 text-muted-foreground" />
          )}
        </div>

        {/* Info */}
        <div className="flex-1 min-w-0">
          {isEditing ? (
            <div className="pointer-events-auto flex items-center gap-1" onBlur={(event) => {
              if (!event.currentTarget.contains(event.relatedTarget)) handleSaveName();
            }}>
              <Input
                aria-label="角色名称"
                containerClassName="min-w-0 flex-1"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                onKeyDown={handleKeyDown}
                className="h-7 text-sm"
                autoFocus
              />
              <Button
                type="button"
                aria-label="保存名称"
                size="icon" 
                variant="text" 
                className="h-7 w-7"
                onClick={handleSaveName}
              >
                <Check className="h-3 w-3" />
              </Button>
              <Button
                type="button"
                aria-label="取消改名"
                size="icon" 
                variant="text" 
                className="h-7 w-7"
                onMouseDown={(event) => event.preventDefault()}
                onClick={handleCancelEdit}
              >
                <X className="h-3 w-3" />
              </Button>
            </div>
          ) : (
            <div className="flex items-center justify-between">
              <h3 className="font-medium text-sm truncate">{character.name}</h3>
              <div className="pointer-events-auto flex items-center gap-1 flex-shrink-0">
                <Button
                  type="button"
                  aria-label="改名"
                  size="icon" 
                  variant="text" 
                  className="h-6 w-6"
                  onClick={handleStartRename}
                >
                  <Edit3 className="h-3 w-3" />
                </Button>
                <Button
                  type="button"
                  aria-label="删除角色"
                  size="icon" 
                  variant="text" 
                  className="h-6 w-6 text-destructive hover:text-destructive"
                  onClick={onDelete}
                >
                  <Trash2 className="h-3 w-3" />
                </Button>
              </div>
            </div>
          )}

          {/* Description preview */}
          {character.description && !isEditing && (
            <p className="text-xs text-muted-foreground truncate mt-1">
              {character.description}
            </p>
          )}

          {/* View count and wardrobe */}
          <div className="flex items-center gap-3 mt-1">
            <div className="flex items-center gap-1">
              <ImageIcon className="h-3 w-3 text-muted-foreground" />
              <span className="text-xs text-muted-foreground">
                {viewCount > 0 ? `${viewCount} 视图` : "未生成"}
              </span>
            </div>
            <Button
              type="button"
              aria-label="管理衣橱"
              size="sm"
              variant="ghost"
              className="pointer-events-auto h-5 px-1.5 text-xs gap-1"
              onClick={() => setShowWardrobe(true)}
            >
              <Shirt className="h-3 w-3" />
              {variationCount > 0 ? `${variationCount} 变体` : "衣橱"}
            </Button>
          </div>
        </div>
      </div>

      {/* Expanded views preview */}
      {isSelected && character.views.length > 0 && (
        <div className="pointer-events-none relative mt-3 pt-3 border-t">
          <div className="text-xs text-muted-foreground mb-2">角色视图</div>
          <div className="grid grid-cols-4 gap-2">
            {character.views.map((view) => (
              <div 
                key={view.viewType}
                data-character-preview
                className="pointer-events-auto relative aspect-square cursor-pointer overflow-hidden rounded-md bg-muted group"
              >
                <LocalImage
                  src={view.imageUrl}
                  alt={`${character.name} - ${view.viewType}`}
                  className="w-full h-full object-cover"
                />
                <ResolutionBadge src={view.imageUrl} />
                <button
                  type="button"
                  aria-label={`角色视图：${PREVIEW_LABELS[view.viewType] ?? view.viewType}`}
                  aria-pressed={isSelected}
                  onClick={handlePreviewSelect}
                  className="absolute inset-0 z-10 flex cursor-pointer items-center justify-center rounded-md bg-background/80 opacity-0 backdrop-blur-xs transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="text-[10px] text-foreground font-medium capitalize">
                    {PREVIEW_LABELS[view.viewType] ?? view.viewType}
                  </span>
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Expanded variations preview */}
      {isSelected && variationCount > 0 && (
        <div className="pointer-events-none relative mt-3 pt-3 border-t">
          <div className="text-xs text-muted-foreground mb-2">衣橱变体</div>
          <div className="grid grid-cols-4 gap-2">
            {character.variations?.slice(0, 4).map((variation) => (
              <div 
                key={variation.id}
                data-character-preview
                className="pointer-events-auto relative aspect-square cursor-pointer overflow-hidden rounded-md bg-muted group"
              >
                {variation.referenceImage ? (
                  <>
                    <LocalImage
                      src={variation.referenceImage} 
                      alt={variation.name}
                      className="w-full h-full object-cover"
                    />
                    <ResolutionBadge src={variation.referenceImage} />
                  </>
                ) : (
                  <div className="w-full h-full flex items-center justify-center">
                    <Shirt className="h-4 w-4 text-muted-foreground" />
                  </div>
                )}
                <button
                  type="button"
                  aria-label={`衣橱变体：${variation.name}`}
                  aria-pressed={isSelected}
                  onClick={handlePreviewSelect}
                  className="absolute inset-0 z-10 flex cursor-pointer items-center justify-center rounded-md bg-background/80 opacity-0 backdrop-blur-xs transition-opacity group-hover:opacity-100 focus-visible:opacity-100 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring"
                >
                  <span className="text-[10px] text-foreground font-medium text-center px-1">
                    {variation.name}
                  </span>
                </button>
              </div>
            ))}
            {variationCount > 4 && (
              <button
                type="button"
                aria-label={`查看全部 ${variationCount} 套造型`}
                className="pointer-events-auto aspect-square rounded-md bg-muted overflow-hidden flex items-center justify-center cursor-pointer hover:bg-muted/80 focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-primary/70 focus-visible:ring-inset"
                onClick={() => setShowWardrobe(true)}
              >
                <span className="text-xs text-muted-foreground">+{variationCount - 4}</span>
              </button>
            )}
          </div>
        </div>
      )}
        </div>
      </ContextMenuTrigger>
      <ContextMenuContent>
        <ContextMenuItem onClick={handleStartRename}>
          <Edit3 className="h-4 w-4 mr-2" />
          改名
        </ContextMenuItem>
        <ContextMenuItem onClick={handleCopyName}>
          <Copy className="h-4 w-4 mr-2" />
          复制名称
        </ContextMenuItem>
        <ContextMenuItem onClick={() => setShowWardrobe(true)}>
          <Shirt className="h-4 w-4 mr-2" />
          管理衣橱
        </ContextMenuItem>
        <ContextMenuSeparator />
        <ContextMenuItem 
          onClick={onDelete}
          className="text-destructive focus:text-destructive"
        >
          <Trash2 className="h-4 w-4 mr-2" />
          删除角色
        </ContextMenuItem>
      </ContextMenuContent>
    </ContextMenu>
    </>
  );
}
