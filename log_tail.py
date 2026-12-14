"""Check the last complete line boundary before reusing incremental counts."""


def tail_signature(stream, offset):
    stream.seek(max(0, offset - 128))
    return stream.read(min(offset, 128))


def can_resume(stream, cached, size, head):
    if not cached or size <= cached[1] or not cached[2]:
        return False
    header, tail = cached[3]
    return head.startswith(header) and tail_signature(stream, cached[2]) == tail
