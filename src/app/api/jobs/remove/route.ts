import { NextRequest, NextResponse } from 'next/server';
import { readJobListings, writeJobListings } from '../job-store-utils';
import { isRecord } from '../route-utils';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    if (!isRecord(body)) {
      return NextResponse.json(
        { success: false, error: 'Request body must be an object' },
        { status: 400 }
      );
    }

    const id = typeof body.id === 'string' ? body.id.trim() : '';

    if (!id) {
      return NextResponse.json(
        { success: false, error: 'id is required' },
        { status: 400 }
      );
    }

    const data = readJobListings();
    const listingIndex = data.listings.findIndex((listing) => listing.id === id);

    if (listingIndex === -1) {
      return NextResponse.json(
        { success: false, error: 'Job listing not found' },
        { status: 404 }
      );
    }

    // Removing archives the posting rather than deleting it, so a later search
    // still knows it and never adds it again (the same as jobs.py --status archived).
    const listing = data.listings[listingIndex];
    if (listing.status !== 'archived') {
      const now = new Date().toISOString();
      data.listings[listingIndex] = {
        ...listing,
        status: 'archived',
        statusHistory: [...listing.statusHistory, { status: 'archived', changedAt: now }],
        updatedAt: now,
      };
      writeJobListings(data);
    }

    return NextResponse.json({
      success: true,
      listings: data.listings,
    });
  } catch (error) {
    console.error('Error archiving job listing:', error);
    return NextResponse.json(
      { success: false, error: 'Internal server error' },
      { status: 500 }
    );
  }
}
