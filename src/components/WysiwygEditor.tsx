import React from 'react';
import { useEditor, EditorContent } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import { Table } from '@tiptap/extension-table';
import { TableRow } from '@tiptap/extension-table-row';
import { TableHeader } from '@tiptap/extension-table-header';
import { TableCell } from '@tiptap/extension-table-cell';
import { Image } from '@tiptap/extension-image';
import { Box, HStack, Button, VStack } from '@chakra-ui/react';
import './WysiwygEditor.css';

interface WysiwygEditorProps {
  value: string;
  onChange: (html: string) => void;
  onSave: () => void;
  onCancel: () => void;
}

export const WysiwygEditor: React.FC<WysiwygEditorProps> = ({
  value,
  onChange,
  onSave,
  onCancel,
}) => {
  const editor = useEditor({
    extensions: [
      StarterKit,
      Table.configure({
        resizable: true,
      }),
      TableRow,
      TableHeader,
      TableCell,
      Image.configure({
        allowBase64: true,
      }),
    ],
    content: value,
    onUpdate: ({ editor }) => {
      onChange(editor.getHTML());
    },
  });

  if (!editor) {
    return null;
  }

  return (
    <VStack gap={3} align="stretch" h="100%">
      {/* Toolbar */}
      <HStack gap={1} bg="gray.100" p={2} borderRadius="md" wrap="wrap">
        <Button
          size="xs"
          variant={editor.isActive('bold') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleBold().run()}
          colorScheme="gray"
          title="Vet (Ctrl+B)"
        >
          <strong>B</strong>
        </Button>
        <Button
          size="xs"
          variant={editor.isActive('italic') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleItalic().run()}
          colorScheme="gray"
          title="Cursief (Ctrl+I)"
        >
          <em>I</em>
        </Button>
        <Button
          size="xs"
          variant={editor.isActive('strike') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleStrike().run()}
          colorScheme="gray"
          title="Doorgehaald"
        >
          <s>S</s>
        </Button>
        <Box borderLeft="1px solid" borderColor="gray.300" h="24px" />
        <Button
          size="xs"
          variant={editor.isActive('bulletList') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleBulletList().run()}
          colorScheme="gray"
          title="Ongenummerde lijst"
        >
          •
        </Button>
        <Button
          size="xs"
          variant={editor.isActive('orderedList') ? 'solid' : 'outline'}
          onClick={() => editor.chain().focus().toggleOrderedList().run()}
          colorScheme="gray"
          title="Genummerde lijst"
        >
          1.
        </Button>
        <Box borderLeft="1px solid" borderColor="gray.300" h="24px" />
        <Button
          size="xs"
          variant="outline"
          onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}
          colorScheme="gray"
          title="Tabel invoegen"
        >
          ⊞
        </Button>
        <Button
          size="xs"
          variant="outline"
          onClick={() => {
            const input = document.createElement('input');
            input.type = 'file';
            input.accept = 'image/*';
            input.onchange = (e: Event) => {
              const file = (e.target as HTMLInputElement).files?.[0];
              if (file) {
                const reader = new FileReader();
                reader.onload = (event) => {
                  const src = event.target?.result as string;
                  editor.chain().focus().setImage({ src }).run();
                };
                reader.readAsDataURL(file);
              }
            };
            input.click();
          }}
          colorScheme="gray"
          title="Afbeelding invoegen"
        >
          🖼
        </Button>
        <Box borderLeft="1px solid" borderColor="gray.300" h="24px" />
        <Button
          size="xs"
          variant="outline"
          onClick={() => editor.chain().focus().clearNodes().run()}
          colorScheme="gray"
          title="Opmaak wissen"
        >
          ⟲
        </Button>
      </HStack>

      {/* Editor */}
      <Box
        className="tiptap-editor-wrapper"
        flex={1}
        bg="white"
        borderWidth="1px"
        borderColor="gray.200"
        borderRadius="md"
        p={3}
        overflowY="auto"
      >
        <EditorContent editor={editor} />
      </Box>

      {/* Action Buttons */}
      <HStack gap={2} w="100%">
        <Button colorScheme="blue" onClick={onSave} flex={1} size="sm">
          Opslaan
        </Button>
        <Button colorScheme="gray" variant="outline" onClick={onCancel} flex={1} size="sm">
          Annuleren
        </Button>
      </HStack>
    </VStack>
  );
};
